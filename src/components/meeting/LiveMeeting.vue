<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import {
  ArrowLeft, AudioLines, ChevronDown, Link2, Circle, FileText, Folder, Mic, MonitorSpeaker,
  Pause, Play, Plus, Radio, Search, Sparkles, Square, Upload, UserRoundPlus, X,
} from '@lucide/vue';
import VeloBrand from '@/components/common/VeloBrand.vue';
import { useI18n } from '@/composables/useI18n';
import { useLibraryStore } from '@/stores/libraryStore';
import { useMeetingStore } from '@/stores/meetingStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { selectMeetingAudio, type MeetingAudioChoice } from '@/types/meetingAudio';
import { useTranscriptStore } from '@/stores/transcriptStore';
import { playLibraryRecording } from '@/services/mediaIngestion';
import ServerMeetBot from './ServerMeetBot.vue';
import { formatTime } from '@/utils/formatters';
import type { MeetingLine, MeetingRole } from '@/types/meeting';
import type { Messages } from '@/locales/en';

const { t } = useI18n();
const store = useMeetingStore();
const library = useLibraryStore();
const title = ref('');
const audioKey = 'velo.meeting.audio';
function readAudioChoice(): MeetingAudioChoice {
  try {
    const saved = JSON.parse(localStorage.getItem(audioKey) ?? '{}') as MeetingAudioChoice | null;
    return {
      microphone: typeof saved?.microphone === 'string' ? saved.microphone : undefined,
      source: typeof saved?.source === 'string' ? saved.source : undefined,
    };
  } catch {
    return {};
  }
}
const audioPreference = ref(readAudioChoice());
const captureAudio = computed(() => selectMeetingAudio(store.devices, audioPreference.value));
const micDevice = computed(() => captureAudio.value.microphone || store.devices.default_mic);
const sourceInputs = computed(() => [...new Set(store.devices.inputs)].filter(name => name !== micDevice.value));
const routedDevice = computed(() => captureAudio.value.source?.startsWith('input:')
  ? captureAudio.value.source.slice(6) : undefined);
const devicesReady = computed(() => !store.devicesLoading && captureAudio.value.source !== undefined && !!micDevice.value);
const audioLocked = computed(() => store.active || store.checkingAudio || store.devicesLoading);
const transcription = useTranscriptStore();
const project = ref('');
const allowed = ref(false);
const search = ref('');
const personForm = ref(false);
const personName = ref('');
const role = ref<MeetingRole>('customer');
const editing = ref<MeetingLine | null>(null);
const chosen = ref('');
const all = ref(false);
const note = ref('');
const mentions = ref<string[]>([]);
const tab = ref<'notes' | 'summary'>('notes');
const importOpen = ref(false);
const offset = ref(0);
const upload = ref<HTMLInputElement>();
const pairingInput = ref<HTMLInputElement>();
const importError = ref(false);
const readerOpening = ref(false);
const readerError = ref(false);
const thread = ref<HTMLElement>();
const surface = ref<HTMLElement>();
const playback = ref('');
let sample: HTMLAudioElement | undefined;
let sampleUrl = '';
let playRequest = 0;

const platformName = { meet: 'Google Meet', teams: 'Microsoft Teams', zoom: 'Zoom' } as const;
const people = computed(() => store.record?.people ?? []);
const lines = computed(() => store.record?.lines.filter(line =>
  !search.value || [line.text, nameOf(line.person)].some(text =>
    text.toLocaleLowerCase().includes(search.value.toLocaleLowerCase()),
  ),
) ?? []);
const count = computed(() => (editing.value?.group && store.record?.lines.filter(line =>
  line.group === editing.value?.group && (!line.corrected || line.id === editing.value?.id),
).length) || 0);
const mentionQuery = computed(() => note.value.match(/(?:^|\s)@([^@\s]*)$/));
const suggestions = computed(() => {
  const query = mentionQuery.value?.[1];
  return query === undefined ? [] : people.value.filter(person =>
    !mentions.value.includes(person.id) && person.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
});
const groups = computed(() => [
  { id: 'all', name: t('meeting.all'), sessions: store.archive },
  ...library.snapshot.projects.map(item => ({
    id: item.id, name: item.name, sessions: store.archive.filter(record => record.project === item.id),
  })).filter(group => group.sessions.length),
]);
const filter = ref('all');
const filteredArchive = computed(() => groups.value.find(group => group.id === filter.value)?.sessions ?? store.archive);
const status = computed<keyof Messages>(() => `meeting.phase.${store.phase}`);
const previewSource = computed(() => store.record?.imported ? 'meeting.imported' :
  store.captionConnected ? 'meeting.caption.connected' : 'meeting.manual');
const shortError = (code: string): keyof Messages => {
  const known = ['device', 'permission', 'storage', 'model', 'busy', 'same_input', 'format', 'ended', 'transcription'];
  return known.includes(code) ? `meeting.error.${code}` as keyof Messages : 'meeting.error.general';
};

function nameOf(id: string | null) {
  return people.value.find(person => person.id === id)?.name ?? t('meeting.unknown');
}
function selectAudio(field: keyof MeetingAudioChoice, value: string) {
  audioPreference.value = { ...captureAudio.value, [field]: value === 'unselected' ? undefined : value };
  try {
    localStorage.setItem(audioKey, JSON.stringify(audioPreference.value));
  } catch {
    // The current choice still works when local preferences cannot be saved.
  }
  store.clearAudioCheck();
}
function start() {
  if (allowed.value && devicesReady.value) {
    const { source, microphone } = captureAudio.value;
    void store.start(title.value, 'meet', project.value || null, source || null, microphone || null);
  }
}
function checkAudio() {
  if (devicesReady.value) {
    const { source, microphone } = captureAudio.value;
    void store.startAudioCheck(microphone, source ?? '');
  }
}
async function copyPairingCode() {
  try {
    await navigator.clipboard.writeText(store.captionCode);
  } catch {
    pairingInput.value?.focus();
    pairingInput.value?.select();
  }
}
function close() {
  if (!store.active && !store.checkingAudio) {
    void store.suspendPreview();
    store.visible = false;
  }
}
function keydown(event: KeyboardEvent) {
  event.stopPropagation();
  if (event.key === 'Escape' && editing.value) {
    dismissEditor();
    return;
  }
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.isComposing) return;
  if (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable]')) return;
  const index = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].indexOf(event.key);
  if (index < 0 || (index > 0 && !people.value[index - 1])) return;
  event.preventDefault();
  store.markSpeaker(index === 0 ? null : people.value[index - 1].id);
}
function addPerson() {
  if (store.addPerson(personName.value, role.value)) {
    personForm.value = false;
    personName.value = '';
  }
}
function edit(line: MeetingLine) {
  stopPreview();
  editing.value = line;
  chosen.value = line.person ?? '';
  all.value = false;
}
function dismissEditor() {
  stopPreview();
  editing.value = null;
}
function saveCorrection() {
  if (editing.value) store.editSpeaker(editing.value.id, chosen.value || null, all.value && count.value > 1);
  dismissEditor();
}
function stopPreview() {
  playRequest++;
  sample?.pause();
  sample = undefined;
  if (sampleUrl) URL.revokeObjectURL(sampleUrl);
  sampleUrl = '';
  playback.value = '';
}
async function preview(id: string, start: number, end: number) {
  if (!store.record || !['paused', 'review'].includes(store.phase)) return;
  const wasPlaying = playback.value === id;
  stopPreview();
  if (wasPlaying) return;
  const request = playRequest;
  const meeting = store.record.id;
  try {
    const bytes = await invoke<ArrayBuffer>('meeting_clip', { id: meeting, start, end: Math.min(end, start + 30) });
    if (request !== playRequest || meeting !== store.record?.id || !['paused', 'review'].includes(store.phase)) return;
    sampleUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    sample = new Audio(sampleUrl);
    sample.addEventListener('ended', stopPreview, { once: true });
    playback.value = id;
    await sample.play();
  } catch {
    if (request === playRequest) {
      stopPreview();
      store.error = 'storage';
    }
  }
}
async function jumpLive() {
  await nextTick();
  thread.value?.scrollTo({ top: thread.value.scrollHeight });
}
function mention(id: string) {
  mentions.value.push(id);
  note.value = note.value.replace(/@[^@\s]*$/, '').trimEnd();
}
function saveNote() {
  if (!note.value.trim()) return;
  store.addNote(note.value, mentions.value);
  note.value = '';
  mentions.value = [];
}
async function importVtt(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  const id = store.record?.id;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error('VTT file size');
    const input = await file.text();
    if (id !== store.record?.id) return;
    importError.value = !store.importTranscript(input, Number(offset.value));
    if (!importError.value) {
      dismissEditor();
      importOpen.value = false;
    }
  } catch {
    importError.value = true;
  } finally {
    if (upload.value) upload.value.value = '';
  }
}
async function openReader() {
  if (!store.record || readerOpening.value || store.active) return;
  const meeting = store.record;
  readerOpening.value = true;
  readerError.value = false;
  try {
    await store.suspendPreview();
    const path = await store.registerRecording(meeting);
    if (!await playLibraryRecording(path)) throw new Error('Open recording');
    useWorkspaceStore().view = 'summary';
    useTranscriptStore().showReading();
    close();
  } catch {
    readerError.value = true;
  } finally {
    readerOpening.value = false;
  }
}

watch(() => store.record?.id, () => {
  dismissEditor();
  search.value = '';
  tab.value = 'notes';
  note.value = '';
  mentions.value = [];
  importOpen.value = false;
  importError.value = false;
  readerError.value = false;
});
watch(() => store.phase, phase => {
  if (phase === 'recording') stopPreview();
});
watch(() => store.record?.lines.length, () => {
  const element = thread.value;
  if (element && !editing.value && !search.value && element.scrollHeight - element.scrollTop - element.clientHeight < 110) {
    void jumpLive();
  }
});
watch(
  [() => captureAudio.value.microphone, () => captureAudio.value.source],
  () => store.clearAudioCheck(),
);
onMounted(() => {
  surface.value?.focus();
  void transcription.refreshEngine();
});
onBeforeUnmount(stopPreview);
</script>

<template>
  <section ref="surface" class="meeting" tabindex="-1" :aria-label="t('meeting.title')" @keydown="keydown">
    <aside class="rail">
      <button class="brand" :disabled="store.active || store.checkingAudio || readerOpening" :aria-label="t('meeting.back')" @click="close"><VeloBrand /></button>
      <div class="current"><Radio :size="17" /> {{ t('meeting.title') }}</div>
      <button class="action px-3 py-2 justify-center" :disabled="store.active || store.checkingAudio" @click="store.setup()"><Plus :size="17" />{{ t('meeting.new') }}</button>
      <div class="archive">
        <h2>{{ t('meeting.archive') }}</h2>
        <button v-for="group in groups" :key="group.id" class="archive-item" :aria-pressed="group.id === filter" @click="filter = group.id">
          <Folder :size="15" class="shrink-0" /><span class="truncate">{{ group.name }}</span><small>{{ group.sessions.length }}</small>
        </button>
        <div class="mt-3 space-y-1">
          <button v-for="item in filteredArchive" :key="item.id" class="archive-item" :disabled="store.active || store.checkingAudio || readerOpening" :aria-current="item.id === store.record?.id ? 'true' : undefined" @click="store.review(item.id)">
            <FileText :size="15" class="shrink-0" /><span class="truncate" :title="item.title">{{ item.title }}</span>
          </button>
        </div>
      </div>
      <button class="plain mt-auto" :disabled="store.active || store.checkingAudio || readerOpening" @click="close"><ArrowLeft :size="17" />{{ t('meeting.back') }}</button>
    </aside>

    <header class="header" data-tauri-drag-region>
      <div class="min-w-0">
        <h1 class="truncate">{{ store.record?.title ?? t('meeting.new') }}</h1>
        <div v-if="store.record" class="flex flex-wrap items-center gap-2 mt-1 text-xs text-fg/60">
          <span>{{ platformName[store.record.platform] }}</span><span>· {{ t('meeting.guest') }}</span>
          <span class="status" :class="{ 'live-status': store.phase === 'recording' }"><Circle :size="7" fill="currentColor" />{{ t(status) }}</span>
        </div>
      </div>
      <div class="mobile-back">
        <button v-if="store.phase === 'review'" class="plain" :disabled="readerOpening" :title="t('meeting.new')" :aria-label="t('meeting.new')" @click="store.setup"><Plus :size="19" /></button>
        <button class="plain" :disabled="store.active || store.checkingAudio || readerOpening" :title="t('meeting.back')" :aria-label="t('meeting.back')" @click="close"><ArrowLeft :size="19" /></button>
      </div>
    </header>

    <main v-if="!store.record || store.phase === 'starting'" class="setup">
      <ServerMeetBot :disabled="store.active || store.checkingAudio" />
      <form class="setup-card" @submit.prevent="start">
        <div class="flex items-center gap-2"><Radio :size="22" class="text-accent" /><h2>{{ t('meeting.setup') }} · Google Meet</h2></div>
        <label>{{ t('meeting.name') }}<input v-model="title" maxlength="120" required :placeholder="t('meeting.nameHint')" /></label>
        <label>{{ t('meeting.project') }}
          <select v-model="project">
            <option value="">{{ t('meeting.noProject') }}</option>
            <option v-for="item in library.snapshot.projects" :key="item.id" :value="item.id">{{ item.name }}</option>
          </select>
        </label>
        <fieldset class="audio-setup" :disabled="audioLocked">
          <legend>{{ t('meeting.audioSetup') }}</legend>
          <div class="audio-selects">
            <label>{{ t('meeting.mic') }}
              <select :value="captureAudio.microphone" @change="selectAudio('microphone', ($event.target as HTMLSelectElement).value)">
                <option value="">{{ store.devices.default_mic || t('meeting.defaultMic') }}</option>
                <option v-for="name in [...new Set(store.devices.inputs)].filter(name => name !== store.devices.default_mic)" :key="name" :value="name">{{ name }}</option>
              </select>
            </label>
            <label>{{ t('meeting.input') }}
              <select :value="captureAudio.source ?? 'unselected'" @change="selectAudio('source', ($event.target as HTMLSelectElement).value)">
                <option value="unselected" disabled>{{ t('meeting.chooseAudio') }}</option>
                <option v-if="store.devices.system" value="default-output">{{ t('meeting.defaultOutput') }}</option>
                <option v-for="name in sourceInputs" :key="name" :value="'input:' + name">{{ name }}</option>
                <option value="">{{ t('meeting.micOnly') }}</option>
              </select>
            </label>
          </div>
          <p v-if="routedDevice" class="hint">{{ t('meeting.meetSpeaker', { device: routedDevice }) }}</p>
          <p v-else-if="!store.devices.system && captureAudio.source === undefined" class="hint">{{ t('meeting.loopback') }}</p>
          <p v-else-if="captureAudio.source === ''" class="text-warning text-xs">{{ t('meeting.micOnlyWarning') }}</p>
          <button class="plain w-fit" type="button" @click="store.refreshDevices">{{ t(store.devicesLoading ? 'meeting.loadingDevices' : 'meeting.refreshDevices') }}</button>
        </fieldset>
        <section class="audio-check">
          <div class="flex flex-wrap items-center gap-2 justify-between">
            <h3 class="font-semibold">{{ t('meeting.soundCheck') }}</h3>
            <button v-if="!store.checkingAudio" type="button" class="plain" :disabled="!devicesReady || store.active" @click="checkAudio">
              <AudioLines :size="16" />{{ t('meeting.testAudio') }}
            </button>
            <button v-else type="button" class="plain" :disabled="store.audioCheck?.phase !== 'checking'" @click="store.stopAudioCheck">
              <Square :size="13" />{{ t('meeting.stopTest') }}
            </button>
          </div>
          <p class="hint">{{ t('meeting.soundCheckHint') }}</p>
          <div v-if="store.audioCheck" class="audio-check-meters">
            <label>
              <span>{{ t('meeting.mic') }}</span>
              <meter :aria-label="t('meeting.mic')" :value="Math.sqrt(store.audioCheck.mic)" min="0" max="1" />
              <span class="meter-status" :class="{ 'text-success': store.audioCheck.micPeak >= 0.008 }">
                {{ t(store.audioCheck.micPeak >= 0.008 ? 'meeting.signalSeen' : 'meeting.signalMissing') }}
              </span>
            </label>
            <label v-if="store.audioCheck.systemSelected">
              <span>{{ t('meeting.system') }}</span>
              <meter :aria-label="t('meeting.system')" :value="Math.sqrt(store.audioCheck.system)" min="0" max="1" />
              <span class="meter-status" :class="{ 'text-success': store.audioCheck.systemPeak >= 0.025 }">
                {{ t(store.audioCheck.systemPeak >= 0.025 ? 'meeting.signalSeen' : 'meeting.signalMissing') }}
              </span>
            </label>
          </div>
          <p v-if="store.audioCheck?.phase === 'checking'" class="hint" role="status">{{ t('meeting.checkTime', { elapsed: Math.floor(store.audioCheck.elapsed) }) }}</p>
        </section>
        <div v-if="transcription.engine && !transcription.engine.ready" class="model-setup">
          <div>
            <p class="font-semibold">{{ t('meeting.prepareWhisper') }}</p>
            <p class="hint">{{ t('meeting.prepareWhisperHint') }}</p>
            <p v-if="transcription.modelError" class="text-danger text-xs" role="alert">{{ transcription.modelError }}</p>
          </div>
          <button v-if="!transcription.isDownloading" type="button" class="plain" :disabled="store.active" @click="transcription.downloadModel()">{{ t('meeting.downloadWhisper') }}</button>
          <button v-else type="button" class="plain" @click="transcription.cancelDownload">{{ t('meeting.cancel') }}</button>
        </div>
        <label class="check"><input v-model="allowed" type="checkbox" />{{ t('meeting.notice') }}</label>
        <p v-if="store.error" class="text-danger text-sm" role="alert">{{ t(shortError(store.error)) }}</p>
        <button class="action justify-center px-4 py-2.5" :disabled="!allowed || !title.trim() || audioLocked || !devicesReady">
          <Circle :size="10" fill="currentColor" />{{ t(store.active ? 'meeting.phase.starting' : 'meeting.start') }}
        </button>
      </form>
      <div v-if="!store.active && filteredArchive.length" class="mobile-history">
        <h2>{{ t('meeting.archive') }}</h2>
        <button v-for="item in filteredArchive" :key="item.id" class="archive-item" @click="store.review(item.id)"><FileText :size="16" />{{ item.title }}</button>
      </div>
    </main>

    <template v-else>
      <main class="conversation">
        <div class="section-head">
          <h2>{{ t(store.phase === 'review' ? 'meeting.transcript' : 'meeting.liveTranscript') }}</h2>
          <label class="search"><Search :size="15" /><input v-model="search" type="search" :aria-label="t('meeting.search')" :placeholder="t('meeting.search')" /></label>
        </div>
        <div v-if="store.error || store.saveError || store.liveError || store.libraryError" class="alerts" aria-live="polite">
          <p v-if="store.error">{{ t(shortError(store.error)) }}</p>
          <div v-if="store.saveError">{{ t('meeting.error.storage') }} <button class="text-accent underline" @click="store.persist">{{ t('meeting.retrySave') }}</button></div>
          <div v-if="store.libraryError">{{ t('library.unsaved') }} <button class="text-accent underline" @click="store.record && store.registerRecording(store.record).catch(() => {})">{{ t('meeting.retrySave') }}</button></div>
          <div v-if="store.liveError">{{ t(shortError(store.liveError)) }} <button class="text-accent underline" @click="store.retryPreview">{{ t('meeting.retry') }}</button></div>
        </div>
        <div ref="thread" class="thread" tabindex="0">
          <p v-if="!lines.length" class="hint p-4">{{ t(search ? 'meeting.noResults' : 'meeting.waiting') }}</p>
          <div v-for="line in lines" :key="line.id" class="mb-2">
            <div class="utterance" :class="{ selected: editing?.id === line.id }">
              <button class="stamp" :title="t('meeting.listen')" :disabled="!['paused', 'review'].includes(store.phase)" @click="preview(line.id, line.start, line.end)">{{ formatTime(line.start) }}</button>
              <span class="avatar" :class="line.person ? 'person-avatar' : 'unknown-avatar'">{{ line.person ? nameOf(line.person).slice(0, 1) : '?' }}</span>
              <div class="min-w-0">
                <button class="speaker-name" :aria-expanded="editing?.id === line.id" @click="editing?.id === line.id ? dismissEditor() : edit(line)">
                  {{ nameOf(line.person) }} <ChevronDown :size="14" />
                  <small v-if="line.speakerSource === 'meet'" class="text-accent font-normal">{{ t('meeting.caption.source') }}</small>
                </button>
                <p class="select-text break-words text-fg/90">{{ line.text }}</p>
              </div>
            </div>
            <form v-if="editing?.id === line.id" class="editor" @submit.prevent="saveCorrection">
              <div class="flex items-center justify-between gap-2">
                <h3>{{ t('meeting.correct') }}</h3>
                <button type="button" class="plain" :aria-label="t('meeting.cancel')" @click="dismissEditor"><X :size="17" /></button>
              </div>
              <button type="button" class="plain text-accent" :disabled="!['paused', 'review'].includes(store.phase)" @click="preview(line.id, line.start, line.end)">
                <component :is="playback === line.id ? Pause : Play" :size="15" />{{ t('meeting.listen') }} · {{ formatTime(Math.ceil(line.end - line.start)) }}
              </button>
              <span v-if="store.phase === 'recording'" class="hint">{{ t('meeting.pauseToListen') }}</span>
              <label>{{ t('meeting.speakerName') }}
                <select v-model="chosen">
                  <option value="">{{ t('meeting.unknown') }}</option>
                  <option v-for="person in people" :key="person.id" :value="person.id">{{ person.name }} · {{ t(`meeting.role.${person.role}`) }}</option>
                </select>
              </label>
              <div class="flex flex-wrap gap-3">
                <label class="check"><input v-model="all" type="radio" :value="false" />{{ t('meeting.justThis') }}</label>
                <label v-if="count > 1" class="check"><input v-model="all" type="radio" :value="true" />{{ t('meeting.allSegments', { count }) }}</label>
              </div>
              <div class="flex justify-end gap-2 mt-1">
                <button type="button" class="plain" @click="dismissEditor">{{ t('meeting.cancel') }}</button>
                <button class="action px-3 py-1.5">{{ t('meeting.saveName') }}</button>
              </div>
            </form>
          </div>
        </div>
        <div class="transcript-foot">
          <span v-if="store.transcribing" role="status">{{ t('meeting.transcribing') }}</span>
          <button v-if="store.active && lines.length" class="plain text-accent ml-auto" @click="jumpLive">{{ t('meeting.latest') }}</button>
          <button v-if="store.phase === 'review'" class="plain ml-auto" :aria-expanded="importOpen" @click="importOpen = !importOpen"><Upload :size="15" />{{ t('meeting.import') }}</button>
        </div>
        <div v-if="importOpen" class="import-panel">
          <p class="hint">{{ t('meeting.importHint') }}</p>
          <label>{{ t('meeting.offset') }}<input v-model.number="offset" type="number" step="0.1" /></label>
          <input ref="upload" type="file" accept=".vtt,text/vtt" class="hidden" @change="importVtt" />
          <button class="action px-3 py-1.5" @click="upload?.click()">{{ t('meeting.chooseVtt') }}</button>
          <p v-if="importError" role="alert" class="text-danger text-sm">{{ t('meeting.badVtt') }}</p>
        </div>
      </main>

      <aside class="details">
        <div class="section-head">
          <h2>{{ t('meeting.tag') }}</h2>
          <span class="text-xs text-warning">{{ t(previewSource) }}</span>
          <button class="plain" :title="t('meeting.addPerson')" :aria-label="t('meeting.addPerson')" :aria-expanded="personForm" @click="personForm = !personForm"><UserRoundPlus :size="19" /></button>
        </div>
        <section v-if="store.record.platform === 'meet' && store.active" class="caption-pairing">
          <button v-if="!store.captionCode" class="plain w-fit" :disabled="store.phase !== 'recording'" @click="store.pairCaptions">
            <Link2 :size="16" />{{ t('meeting.caption.connect') }}
          </button>
          <template v-else>
            <div class="flex items-center gap-2">
              <input ref="pairingInput" :value="store.captionCode" readonly :aria-label="t('meeting.caption.code')" />
              <button class="plain shrink-0" @click="copyPairingCode">{{ t('meeting.caption.copy') }}</button>
              <button class="plain shrink-0" :aria-label="t('meeting.caption.stop')" :title="t('meeting.caption.stop')" @click="store.unpairCaptions"><X :size="16" /></button>
            </div>
            <p class="hint">{{ t('meeting.caption.hint') }}</p>
          </template>
          <p v-if="store.captionError" role="alert" class="text-danger text-xs">{{ t('meeting.caption.error') }}</p>
        </section>
        <form v-if="personForm" class="add-person" @submit.prevent="addPerson">
          <input v-model="personName" required maxlength="80" :aria-label="t('meeting.speakerName')" :placeholder="t('meeting.speakerName')" />
          <select v-model="role" :aria-label="t('meeting.roleLabel')">
            <option value="customer">{{ t('meeting.role.customer') }}</option><option value="support">{{ t('meeting.role.support') }}</option>
          </select>
          <button class="action px-2.5 py-1.5"><Plus :size="16" />{{ t('meeting.add') }}</button>
        </form>
        <div class="people">
          <p v-if="!people.length" class="hint">{{ t('meeting.addHint') }}</p>
          <button v-for="(person, i) in people" :key="person.id" class="person" :class="{ marked: store.selectedSpeaker === person.id && store.phase === 'recording' }" :disabled="store.phase !== 'recording'" :aria-pressed="store.selectedSpeaker === person.id && store.phase === 'recording'" @click="store.markSpeaker(person.id)">
            <span class="avatar" :class="['person-avatar', 'color-' + (i % 3)]">{{ person.name.slice(0, 1) }}</span>
            <span class="min-w-0"><strong class="block truncate">{{ person.name }}</strong><small class="block text-fg/55">{{ t(`meeting.role.${person.role}`) }}</small></span>
            <kbd v-if="i < 9 && store.active">{{ i + 1 }}</kbd>
          </button>
          <button v-if="store.phase === 'recording' && store.selectedSpeaker" class="plain ml-auto mt-1" @click="store.markSpeaker(null)">{{ t('meeting.clearSpeaker') }} <kbd>0</kbd></button>
        </div>

        <div class="tabs">
          <button :aria-pressed="tab === 'notes'" @click="tab = 'notes'"><FileText :size="16" />{{ t('meeting.notes') }}</button>
          <button :aria-pressed="tab === 'summary'" @click="tab = 'summary'"><Sparkles :size="16" />{{ t('meeting.summary') }}</button>
        </div>
        <section v-if="tab === 'notes'" class="notes">
          <h3>{{ t('meeting.followUp') }}</h3>
          <p v-if="!store.record.notes.length" class="hint">{{ t('meeting.noNotes') }}</p>
          <label v-for="item in store.record.notes" :key="item.id" class="note">
            <input type="checkbox" :checked="item.done" @change="store.toggleNote(item.id)" />
            <span><small class="text-fg/50 mr-2">{{ formatTime(item.time) }}</small><span v-for="id in item.people" :key="id" class="chip mr-1">@{{ nameOf(id) }}</span><span :class="{ 'line-through text-fg/60': item.done }">{{ item.text }}</span></span>
          </label>
          <form class="composer" @submit.prevent="saveNote">
            <div v-if="mentions.length" class="flex flex-wrap gap-2 mb-2">
              <button v-for="id in mentions" :key="id" class="chip" type="button" @click="mentions = mentions.filter(value => value !== id)">@{{ nameOf(id) }} <X :size="12" /></button>
            </div>
            <textarea v-model="note" rows="2" maxlength="2000" :placeholder="t('meeting.mentionHint')" :aria-label="t('meeting.notes')" />
            <div v-if="suggestions.length" class="suggestions">
              <button v-for="person in suggestions" :key="person.id" type="button" class="plain w-full" @click="mention(person.id)">@{{ person.name }} · {{ t(`meeting.role.${person.role}`) }}</button>
            </div>
            <button class="action mt-2 px-3 py-1.5" :disabled="!note.trim()">{{ t('meeting.addNote') }}</button>
          </form>
        </section>
        <section v-else class="notes">
          <h3>{{ t('meeting.summary') }}</h3>
          <p class="hint">{{ t(store.active ? 'meeting.stopForSummary' : 'meeting.summaryHint') }}</p>
          <button class="action px-3 py-2" :disabled="store.active || readerOpening || store.record.duration <= 0" @click="openReader"><Sparkles :size="15" />{{ t('meeting.openSummary') }}</button>
          <p v-if="readerError" class="text-danger text-sm" role="alert">{{ t('meeting.error.storage') }}</p>
        </section>
      </aside>
    </template>

    <footer v-if="store.record && store.phase !== 'starting'" class="transport">
      <span class="flex items-center gap-2 font-mono text-xl font-semibold tabular-nums">
        <Circle :size="14" fill="currentColor" :class="store.phase === 'recording' ? 'text-danger' : 'text-fg/30'" />{{ formatTime(store.record.duration) }}
      </span>
      <div class="wave" aria-hidden="true">
        <AudioLines v-if="!store.waveform.length" :size="20" />
        <span v-for="(peak, i) in store.waveform" :key="i" :style="{ height: Math.max(2, Math.sqrt(peak) * 36) + 'px' }" />
      </div>
      <template v-if="store.active">
        <label class="level"><Mic :size="18" /><span>{{ t('meeting.mic') }}</span><meter :aria-label="t('meeting.mic')" :value="store.meters.mic" min="0" max="1" /></label>
        <label v-if="store.systemSelected" class="level"><MonitorSpeaker :size="18" /><span>{{ t('meeting.system') }}</span><meter :aria-label="t('meeting.system')" :value="store.meters.system" min="0" max="1" /></label>
        <button class="round bg-blue-600" :disabled="store.phase === 'stopping'" :title="t(store.phase === 'paused' ? 'meeting.resume' : 'meeting.pause')" :aria-label="t(store.phase === 'paused' ? 'meeting.resume' : 'meeting.pause')" @click="store.control(store.phase === 'paused' ? 'resume' : 'pause')"><component :is="store.phase === 'paused' ? Play : Pause" :size="20" fill="currentColor" /></button>
        <button class="round bg-red-600" :disabled="store.phase === 'stopping'" :title="t('meeting.stop')" :aria-label="t('meeting.stop')" @click="store.control('stop')"><Square :size="17" fill="currentColor" /></button>
      </template>
      <button v-else class="action px-3 py-2" :disabled="readerOpening || store.record.duration <= 0" @click="openReader"><Sparkles :size="16" />{{ t('meeting.openSummary') }}</button>
    </footer>
  </section>
</template>

<style scoped>
.meeting {
  @apply fixed inset-0 z-[51] bg-surface text-fg text-sm;
  font-family: var(--reader-font);
  display: grid;
  grid-template: auto minmax(0, 1fr) auto / clamp(210px, 24.2vw, 268px) minmax(0, 1fr) minmax(220px, 30%);
}
.rail { @apply flex flex-col gap-3 min-h-0 p-3 bg-chrome border-r border-fg/10; grid-row: 1 / 3; }
.brand { @apply flex items-center px-2 pt-4 pb-1 rounded-lg w-fit; }
.current { @apply flex items-center gap-2 p-2 rounded-lg bg-fg/[0.06] text-fg font-medium; }
.archive { @apply min-h-0 overflow-y-auto border-t border-fg/10 pt-3; }
.archive h2, .mobile-history h2 { @apply font-semibold text-fg/65 text-xs mb-1 px-2; }
.archive-item { @apply flex items-center text-left gap-2 w-full p-2 rounded-lg text-fg/75 hover:bg-fg/5 disabled:opacity-50; }
.archive-item small { @apply ml-auto text-fg/45; }
.archive-item[aria-current], .archive-item[aria-pressed="true"] { @apply bg-fg/[0.07] text-fg; }
.header { @apply flex justify-between items-center border-b border-fg/10 px-5 py-3 min-h-[60px]; grid-column: 2 / -1; }
.header h1 { @apply font-semibold text-base; }
.status { @apply inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-fg/15; }
.live-status { @apply border-danger/40 text-danger bg-danger/10; }
.mobile-back, .mobile-history { display: none; }
.setup { @apply min-h-0 overflow-y-auto p-5; grid-column: 2 / -1; }
.setup-card { @apply bg-surface border border-fg/10 rounded-2xl mx-auto max-w-[650px] p-6 grid gap-4; }
.setup-card h2 { @apply font-semibold text-lg; }
.audio-setup, .audio-check { @apply rounded-xl border border-fg/15 px-3 py-2 grid gap-2; }
.audio-setup legend { @apply text-xs font-semibold px-1; }
.audio-selects { @apply grid grid-cols-1 sm:grid-cols-2 gap-2; }
.audio-check-meters { @apply grid gap-1.5; }
.setup-card .audio-check-meters label { @apply grid grid-cols-[minmax(4.5rem,auto)_1fr_auto] items-center gap-2; }
.audio-check-meters meter { @apply h-3 w-full; }
.meter-status { @apply text-fg/55 font-normal; }
.model-setup { @apply rounded-xl bg-accent/10 px-3 py-2 flex items-center justify-between gap-3; }
.conversation, .details { @apply min-w-0 min-h-0 flex flex-col bg-surface; }
.details { @apply border-l border-fg/10 overflow-y-auto; }
.section-head { @apply flex flex-wrap items-center gap-2 justify-between border-b border-fg/10 px-3 py-2.5 shrink-0; }
.section-head h2 { @apply text-base font-semibold; }
.search { @apply flex items-center gap-1.5 rounded-lg border border-fg/15 px-2.5 py-1.5 text-fg/55 max-w-full; }
.search input { @apply min-w-0 bg-transparent outline-none w-36; }
.thread { @apply flex-1 min-h-0 overflow-y-auto px-2 py-3; }
.utterance { @apply grid items-start gap-2.5 py-2 px-2 border border-transparent rounded-lg; grid-template-columns: max-content max-content minmax(0,1fr); }
.utterance.selected { @apply border-warning/60 bg-warning/10; }
.avatar { @apply w-8 h-8 rounded-full grid place-items-center font-bold shrink-0; }
.person-avatar { @apply bg-blue-500/25 text-accent; }
.color-1 { @apply bg-success/20 text-success; }
.color-2 { @apply bg-pink-500/20 text-pink-400; }
.unknown-avatar { @apply bg-warning/20 text-warning; }
.stamp { @apply mt-1 text-xs font-mono text-accent disabled:text-fg/55; }
.speaker-name { @apply flex items-center gap-1 text-left font-semibold hover:text-accent; }
.editor { @apply mx-2 sm:ml-12 mt-2 p-3 rounded-xl border border-fg/15 bg-chrome grid gap-2; }
.editor h3, .notes h3 { @apply font-semibold text-base; }
.alerts { @apply bg-warning/10 text-warning border-b border-warning/20 py-2 px-3 text-xs; }
.transcript-foot { @apply flex gap-2 items-center px-3 py-1 border-t border-fg/10 text-xs text-fg/60; }
.import-panel { @apply grid gap-2 border-t border-fg/10 px-3 py-2; }
.people { @apply p-3 grid gap-2 max-h-[45%] overflow-y-auto shrink-0; }
.person { @apply rounded-lg bg-fg/[0.025] border border-fg/15 flex gap-2 items-center p-2 text-left; }
.person:not(:disabled):hover, .person.marked { @apply bg-accent/10 border-accent/70; }
.person kbd { @apply ml-auto; }
kbd { @apply inline-grid place-content-center min-w-6 h-6 px-1 rounded-md bg-fg/10 font-mono text-xs; }
.caption-pairing { @apply grid gap-1.5 p-2.5 border-b border-fg/10; }
.caption-pairing input { @apply w-full min-w-0 rounded-md px-1.5 py-1.5 text-xs bg-chrome border border-fg/15 select-text; }
.add-person { @apply p-3 grid gap-2 border-b border-fg/10; }
.tabs { @apply flex gap-1 px-3 py-2 border-y border-fg/10; }
.tabs button { @apply flex items-center gap-2 py-1.5 px-3 rounded-lg text-fg/65; }
.tabs button[aria-pressed="true"] { @apply text-fg bg-fg/[0.06]; }
.notes { @apply p-3 grid gap-3; }
.note { @apply flex items-start gap-2 min-w-0 break-words; }
.note > span { @apply min-w-0; }
.note input { @apply mt-1; }
.composer { @apply p-2.5 border border-fg/15 rounded-xl bg-chrome; }
.composer textarea { @apply block w-full bg-transparent p-1 resize-y outline-none; }
.suggestions { @apply border border-fg/15 rounded-md py-1 mt-1 max-h-28 overflow-y-auto; }
.chip { @apply inline-flex items-center gap-1 text-accent bg-accent/15 rounded px-1.5 py-0.5 text-xs; }
.transport { @apply flex gap-3 items-center px-4 py-2.5 border-t border-fg/10 bg-chrome; grid-column: 1 / -1; }
.wave { @apply flex h-9 gap-0.5 items-center flex-1 overflow-hidden text-accent min-w-0; }
.wave span { @apply w-0.5 rounded-full bg-accent shrink-0; }
.level { @apply flex items-center gap-1.5 text-xs text-fg/70; }
.level meter { @apply w-12 h-3 max-w-full; }
.round { @apply rounded-full w-9 h-9 shrink-0 grid place-items-center text-white hover:brightness-110 disabled:opacity-50; }
.action { @apply inline-flex gap-2 items-center rounded-full text-surface font-medium bg-fg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed; }
.plain { @apply inline-flex gap-2 items-center rounded-lg p-1.5 text-fg/75 hover:bg-fg/5 hover:text-fg disabled:opacity-45 disabled:cursor-not-allowed; }
.hint { @apply text-xs leading-relaxed text-fg/60; }
.setup-card label:not(.check), .editor label:not(.check), .import-panel label { @apply grid gap-1.5 text-xs font-semibold; }
.setup-card input:not([type="checkbox"]), .add-person input, select, .import-panel input[type="number"] {
  @apply w-full min-w-0 bg-chrome border border-fg/15 text-fg px-2.5 py-2 rounded-lg outline-none focus:border-accent;
}
.check { @apply inline-flex items-center gap-2 text-fg/75 text-xs; }
input[type="checkbox"], input[type="radio"] { accent-color: rgb(var(--velo-accent)); }
button:focus-visible, textarea:focus-visible, .search:focus-within { @apply outline outline-2 outline-accent outline-offset-2; }
@media (max-width: 780px) {
  .meeting { grid-template-columns: minmax(0,1fr) minmax(190px,32%); }
  .rail { display: none; }
  .header { grid-column: 1 / -1; padding-left: 80px; }
  .setup { grid-column: 1 / -1; }
  .mobile-back { display: inline-flex; }
  .mobile-history { display: block; margin: 14px auto; max-width: 36rem; }
  .level span { display: none; }
}
@media (max-height: 520px) {
  .brand { @apply pt-5 pb-1; }
  .header { @apply py-2; }
  .transport { @apply py-1.5; }
}
</style>
