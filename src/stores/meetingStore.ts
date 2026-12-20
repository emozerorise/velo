import { computed, ref, toRaw } from 'vue';
import { defineStore } from 'pinia';
import { useLibraryStore } from '@/stores/libraryStore';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { correctSpeaker, parseMeetingVtt, speakerAt, type Meeting, type MeetingPlatform, type MeetingRole } from '@/types/meeting';
import { meetSpeaker, type MeetCue } from '@/types/meetingCaptions';
import type { MeetingDevices } from '@/types/meetingAudio';
import type { TranscriptSegment } from '@/types/transcript';

interface CaptureProgress { elapsed: number; mic: number; system: number }
interface CaptureEvent { id: string; ended: boolean; progress?: CaptureProgress; error?: string }
type AudioCheck = CaptureProgress & {
  id: string;
  phase: 'opening' | 'checking' | 'stopping' | 'finished';
  micPeak: number;
  systemPeak: number;
  systemSelected: boolean;
};
interface MeetCaptionEvent {
  id: string;
  elapsed: number;
  captions: Pick<MeetCue, 'id' | 'speaker' | 'text'>[];
}
type Phase = 'setup' | 'starting' | 'recording' | 'paused' | 'stopping' | 'review';

export const useMeetingStore = defineStore('meeting', () => {
  const visible = ref(false);
  const phase = ref<Phase>('setup');
  const archive = ref<Meeting[]>([]);
  const record = ref<Meeting | null>(null);
  const devices = ref<MeetingDevices>({ inputs: [], system: false });
  const devicesLoading = ref(false);
  const audioCheck = ref<AudioCheck | null>(null);
  const checkingAudio = computed(() => !!audioCheck.value && audioCheck.value.phase !== 'finished');
  const systemSelected = ref(false);
  const meters = ref<CaptureProgress>({ elapsed: 0, mic: 0, system: 0 });
  const waveform = ref<number[]>([]);
  const error = ref('');
  const saveError = ref(false);
  const liveError = ref('');
  const transcribing = ref(false);
  const libraryError = ref(false);
  const captionCode = ref('');
  const captionConnected = ref(false);
  const captionError = ref(false);
  const captionCues = new Map<string, MeetCue>();
  let captionSubscription: Promise<unknown> | undefined;
  const library = useLibraryStore();
  const active = computed(() => ['starting', 'recording', 'paused', 'stopping'].includes(phase.value));
  const selectedSpeaker = computed(() => record.value?.marks.at(-1)?.person ?? null);
  let subscribed: Promise<unknown> | undefined;
  let saves = Promise.resolve();
  const registrations = new Map<string, Promise<string>>();
  let lastCheckpoint = 0;
  let cursor = 0;
  let previewId = '';
  let previewJob: { id: string; result: Promise<TranscriptSegment[]> } | undefined;
  let navigation = 0;
  let controlPending = false;

  function remember(meeting: Meeting) {
    archive.value = [meeting, ...archive.value.filter(item => item.id !== meeting.id)]
      .sort((a, b) => b.created - a.created);
  }

  function persist() {
    if (!record.value) return;
    const snapshot = JSON.parse(JSON.stringify(toRaw(record.value))) as Meeting;
    remember(snapshot);
    saves = saves.then(async () => {
      try {
        await invoke('meeting_save', { id: snapshot.id, record: snapshot });
        saveError.value = false;
      } catch {
        saveError.value = true;
      }
    });
  }

  function onCapture(event: CaptureEvent) {
    const check = audioCheck.value;
    if (check?.id === event.id) {
      if (event.progress) {
        Object.assign(check, event.progress);
        check.micPeak = Math.max(check.micPeak, event.progress.mic);
        check.systemPeak = Math.max(check.systemPeak, event.progress.system);
      }
      if (event.ended) {
        if (event.error && check.phase !== 'stopping') error.value = event.error;
        check.phase = 'finished';
      }
      return;
    }
    const meeting = record.value;
    if (!meeting || meeting.id !== event.id) return;
    if (event.progress) {
      meters.value = event.progress;
      meeting.duration = event.progress.elapsed;
      waveform.value = [...waveform.value.slice(-71), Math.max(event.progress.mic, event.progress.system)];
      if (meeting.duration - lastCheckpoint >= 5) {
        lastCheckpoint = meeting.duration;
        persist();
      }
      void updateTranscript();
    }
    if (event.ended) {
      captionCode.value = '';
      captionConnected.value = false;
      phase.value = 'review';
      if (event.error) error.value = event.error;
      meters.value = { elapsed: meeting.duration, mic: 0, system: 0 };
      persist();
      if (meeting.duration > 0) void registerRecording(meeting).catch(() => { libraryError.value = true; });
      void updateTranscript();
    }
  }

  async function open() {
    visible.value = true;
    error.value = '';
    subscribed ??= listen<CaptureEvent>('velo://meeting-capture', event => onCapture(event.payload))
      .catch(err => { subscribed = undefined; throw err; });
    await Promise.all([
      subscribed.catch(() => { error.value = 'device'; }),
      refreshDevices(),
      invoke<Meeting[]>('meeting_list').then(result => {
        for (const meeting of result) if (!archive.value.some(item => item.id === meeting.id)) remember(meeting);
      }).catch(() => { error.value = 'storage'; }),
    ]);
    if (phase.value === 'review' && record.value && !previewId) {
      resetPreview(record.value.id, record.value.previewEnd ?? 0);
      void updateTranscript();
    }
  }

  function applyMeetSpeakers() {
    const meeting = record.value;
    if (!meeting || meeting.imported || !captionCues.size) return false;
    const cues = [...captionCues.values()];
    const earliest = Math.min(...cues.map(cue => cue.start));
    const latest = Math.max(...cues.map(cue => cue.end));
    let changed = false;
    for (const line of meeting.lines) {
      if (line.end < earliest - 9 || line.start > latest + 2) continue;
      if (line.corrected || line.speakerSource === 'manual' || (line.person && line.speakerSource !== 'meet')) continue;
      const name = meetSpeaker(line, cues);
      if (!name && line.speakerSource !== 'meet') continue;
      // Retain old assignments whose captions have aged out of memory.
      if (!name && !cues.some(cue => cue.end >= line.start - 2 && cue.start <= line.end + 9)) continue;
      let person = name ? meeting.people.find(item => item.name === name) : undefined;
      if (name && !person) {
        person = { id: crypto.randomUUID(), name, role: 'unknown' };
        meeting.people.push(person);
      }
      if (line.person !== (person?.id ?? null)) changed = true;
      line.person = person?.id ?? null;
      line.group = person?.id ?? null;
      line.speakerSource = person ? 'meet' : undefined;
    }
    return changed;
  }

  function onMeetCaptions(event: MeetCaptionEvent) {
    if (!captionCode.value || record.value?.id !== event.id || phase.value !== 'recording') return;
    captionConnected.value = true;
    for (const caption of event.captions) {
      const previous = captionCues.get(caption.id);
      captionCues.set(caption.id, { ...caption, start: previous?.start ?? event.elapsed, end: event.elapsed });
    }
    for (const [id, cue] of captionCues) {
      if (event.elapsed - cue.end > 120) captionCues.delete(id);
    }
    while (captionCues.size > 512) {
      const oldest = captionCues.keys().next().value;
      if (oldest === undefined) break;
      captionCues.delete(oldest);
    }
    if (applyMeetSpeakers()) persist();
  }

  async function pairCaptions() {
    const id = record.value?.id;
    if (!id || phase.value !== 'recording') return;
    captionError.value = false;
    captionConnected.value = false;
    try {
      captionSubscription ??= listen<MeetCaptionEvent>('velo://meeting-captions', event => onMeetCaptions(event.payload))
        .catch(err => { captionSubscription = undefined; throw err; });
      await captionSubscription;
      const code = await invoke<string>('meeting_pair_captions', { id });
      if (record.value?.id === id && active.value) captionCode.value = code;
    } catch {
      captionError.value = true;
    }
  }

  async function unpairCaptions() {
    const id = record.value?.id;
    captionCode.value = '';
    captionConnected.value = false;
    if (id) await invoke('meeting_unpair_captions', { id }).catch(() => { captionError.value = true; });
  }

  async function refreshDevices() {
    if (devicesLoading.value) return;
    devicesLoading.value = true;
    try {
      devices.value = await invoke<MeetingDevices>('meeting_devices');
    } catch {
      error.value = 'device';
    } finally {
      devicesLoading.value = false;
    }
  }

  async function startAudioCheck(microphone: string, source: string) {
    if (active.value || phase.value !== 'setup' || checkingAudio.value) return;
    const id = crypto.randomUUID();
    audioCheck.value = {
      id, phase: 'opening', elapsed: 0, mic: 0, system: 0, micPeak: 0, systemPeak: 0,
      systemSelected: !!source,
    };
    error.value = '';
    try {
      await subscribed;
      if (!subscribed) throw 'device';
      await invoke('meeting_start', { id, microphone: microphone || null, source: source || null, checkOnly: true });
      if (audioCheck.value?.id === id && audioCheck.value.phase === 'opening') audioCheck.value.phase = 'checking';
    } catch (err) {
      if (audioCheck.value?.id !== id) return;
      if (audioCheck.value.phase !== 'stopping') error.value = typeof err === 'string' ? err : 'device';
      audioCheck.value.phase = 'finished';
    }
  }

  async function stopAudioCheck() {
    const check = audioCheck.value;
    if (!check || check.phase !== 'checking') return;
    check.phase = 'stopping';
    try {
      await invoke('meeting_control', { id: check.id, action: 'stop' });
    } catch (err) {
      check.phase = 'finished';
      if (err !== 'ended') error.value = typeof err === 'string' ? err : 'device';
    }
  }

  function clearAudioCheck() {
    if (!checkingAudio.value) audioCheck.value = null;
  }

  async function suspendPreview() {
    const pending = previewJob;
    resetPreview('');
    if (!pending) return;
    await invoke('meeting_cancel_preview', { id: pending.id }).catch(() => {});
    await pending.result.catch(() => {});
  }

  function resetPreview(id: string, start = 0) {
    previewId = id;
    cursor = start;
    transcribing.value = false;
    liveError.value = '';
  }

  function setup() {
    if (active.value || checkingAudio.value) return;
    clearAudioCheck();
    navigation++;
    record.value = null;
    phase.value = 'setup';
    error.value = '';
    libraryError.value = false;
    void suspendPreview();
  }

  async function start(title: string, platform: MeetingPlatform, project: string | null, source: string | null, microphone: string | null = null) {
    if (phase.value !== 'setup' || !title.trim() || checkingAudio.value) return;
    clearAudioCheck();
    systemSelected.value = !!source;
    captionCues.clear();
    captionCode.value = '';
    captionConnected.value = false;
    captionError.value = false;
    const id = crypto.randomUUID();
    record.value = { id, title: title.trim().slice(0, 120), platform, project, created: Date.now(), duration: 0,
      people: [], marks: [], lines: [], notes: [] };
    phase.value = 'starting';
    error.value = '';
    lastCheckpoint = 0;
    meters.value = { elapsed: 0, mic: 0, system: 0 };
    waveform.value = [];
    resetPreview(id);
    try {
      await subscribed;
      if (!subscribed) throw 'device';
      // Journal the title before opening capture so a restart can recover the file.
      await invoke('meeting_save', { id, record: record.value });
      await invoke('meeting_start', { id, source, microphone });
      if (phase.value === 'starting') phase.value = 'recording';
      if (record.value?.id === id) persist();
    } catch (err) {
      record.value = null;
      phase.value = 'setup';
      error.value = typeof err === 'string' ? err : 'device';
    }
  }

  async function control(action: 'pause' | 'resume' | 'stop') {
    if (!record.value || controlPending || !['recording', 'paused'].includes(phase.value)) return;
    controlPending = true;
    const previous = phase.value;
    if (action === 'stop') phase.value = 'stopping';
    try {
      await invoke('meeting_control', { id: record.value.id, action });
      if (action !== 'stop' && phase.value === previous) {
        phase.value = action === 'pause' ? 'paused' : 'recording';
      }
    } catch (err) {
      if (phase.value === 'stopping') phase.value = previous;
      error.value = typeof err === 'string' ? err : 'device';
    } finally {
      controlPending = false;
    }
  }

  async function updateTranscript() {
    const meeting = record.value;
    if (!visible.value || !meeting || previewId !== meeting.id || previewJob || liveError.value || meeting.imported) return;
    const remaining = meeting.duration - cursor;
    if (remaining < 15 && (phase.value !== 'review' || remaining < 0.15)) return;
    const start = cursor;
    const end = Math.min(start + 15, meeting.duration);
    const id = meeting.id;
    transcribing.value = true;
    let advanced = false;
    const job = { id, result: invoke<TranscriptSegment[]>('meeting_transcribe', { id, start, end }) };
    previewJob = job;
    try {
      const segments = await job.result;
      if (previewId !== id || record.value?.id !== id || record.value.imported) return;
      meeting.lines.push(...segments.map(segment => {
        const person = speakerAt((segment.start + segment.end) / 2, meeting.marks);
        return { ...segment, id: crypto.randomUUID(), person, group: person };
      }));
      applyMeetSpeakers();
      cursor = end;
      meeting.previewEnd = end;
      advanced = true;
      persist();
    } catch (err) {
      if (previewId === id) liveError.value = typeof err === 'string' ? err : 'transcription';
    } finally {
      if (previewJob === job) previewJob = undefined;
      if (previewId === id) {
        transcribing.value = false;
        if (advanced) void updateTranscript();
      }
    }
  }

  function retryPreview() {
    liveError.value = '';
    void updateTranscript();
  }

  async function review(id: string) {
    if (active.value || checkingAudio.value || id === record.value?.id) return;
    const meeting = archive.value.find(item => item.id === id);
    if (!meeting) return;
    const request = ++navigation;
    await suspendPreview();
    if (request !== navigation || active.value || !visible.value) return;
    captionCues.clear();
    record.value = JSON.parse(JSON.stringify(meeting)) as Meeting;
    resetPreview(meeting.id, meeting.previewEnd ?? 0);
    phase.value = 'review';
    error.value = '';
    libraryError.value = false;
    void updateTranscript();
  }

  function addPerson(name: string, role: MeetingRole) {
    if (!record.value || !name.trim()) return;
    const person = { id: crypto.randomUUID(), name: name.trim(), role };
    record.value.people.push(person);
    persist();
    return person.id;
  }

  function markSpeaker(person: string | null) {
    if (!record.value || phase.value !== 'recording' || selectedSpeaker.value === person) return;
    record.value.marks.push({ time: meters.value.elapsed, person });
    persist();
  }

  function editSpeaker(id: string, person: string | null, all: boolean) {
    if (!record.value) return;
    record.value.lines = correctSpeaker(record.value.lines, id, person, all);
    persist();
  }

  function importTranscript(input: string, offset: number): boolean {
    const meeting = record.value;
    if (!meeting || active.value) return false;
    const { people, lines } = parseMeetingVtt(input, offset);
    const aligned = lines.filter(line => line.start < meeting.duration).map(line => ({
      ...line, end: Math.min(line.end, meeting.duration),
    }));
    if (!aligned.length) return false;
    const imported = new Map(people.map(person => {
      const existing = meeting.people.find(item => item.name.toLocaleLowerCase() === person.name.toLocaleLowerCase());
      if (existing) return [person.id, existing.id];
      meeting.people.push(person);
      return [person.id, person.id];
    }));
    meeting.lines = aligned.map(line => ({
      ...line, person: imported.get(line.person ?? '') ?? null, group: line.group,
    }));
    meeting.imported = true;
    resetPreview('');
    persist();
    return true;
  }

  function registerRecording(meeting: Meeting): Promise<string> {
    const pending = registrations.get(meeting.id);
    if (pending) return pending;
    const operation = (async () => {
      const path = await invoke<string>('meeting_recording', { id: meeting.id });
      await library.initialize();
      if (!library.snapshot.recordings.some(record => record.path === path)) {
        const id = crypto.randomUUID();
        const project = library.snapshot.projects.some(item => item.id === meeting.project) ? meeting.project : null;
        if (!await library.apply({ type: 'add_recordings', entries: [{ id, path }], project_id: project })) {
          throw new Error('Library save');
        }
        const entry = library.snapshot.recordings.find(record => record.id === id);
        if (entry && !await library.apply({ type: 'rename_recording', id, name: meeting.title })) {
          throw new Error('Library title save');
        }
      }
      libraryError.value = false;
      return path;
    })().finally(() => registrations.delete(meeting.id));
    registrations.set(meeting.id, operation);
    return operation;
  }

  function addNote(text: string, people: string[]) {
    if (!record.value || !text.trim()) return;
    record.value.notes.push({ id: crypto.randomUUID(), time: record.value.duration, text: text.trim(), people, done: false });
    persist();
  }

  function toggleNote(id: string) {
    const note = record.value?.notes.find(item => item.id === id);
    if (!note) return;
    note.done = !note.done;
    persist();
  }

  return { visible, phase, record, archive, active, devices, devicesLoading, refreshDevices,
    audioCheck, checkingAudio, startAudioCheck, stopAudioCheck, clearAudioCheck, systemSelected, meters, waveform, error, saveError, liveError,
    captionCode, captionConnected, captionError, pairCaptions, unpairCaptions,
    transcribing, libraryError, registerRecording, suspendPreview, selectedSpeaker, open, setup, start, control, persist, retryPreview, review, addPerson,
    markSpeaker, editSpeaker, importTranscript, addNote, toggleNote };
});
