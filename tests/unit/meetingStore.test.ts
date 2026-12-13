import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useMeetingStore } from '@/stores/meetingStore';
import { emptyLibrary } from '@/types/library';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));

let emit: (event: { payload: unknown }) => void;
let captions: (payload: unknown) => void;

beforeEach(() => {
  vi.resetAllMocks();
  setActivePinia(createPinia());
  vi.mocked(listen).mockImplementation(async (event, handler) => {
    if (event === 'velo://meeting-capture') emit = ({ payload }) => handler({ event, id: 1, payload });
    if (event === 'velo://meeting-captions') captions = payload => handler({ event, id: 2, payload });
    return () => {};
  });
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === 'meeting_devices') return { inputs: [], system: true } as never;
    if (command === 'meeting_pair_captions') return '41000:0123456789abcdef0123456789abcdef' as never;
    if (command === 'meeting_list' || command === 'meeting_transcribe') return [] as never;
    if (command === 'meeting_recording') return '/meetings/record.wav' as never;
    if (command === 'library_load') return emptyLibrary() as never;
    if (command === 'library_mutate' && args && 'mutation' in args) {
      const mutation = args.mutation as { type: string; entries?: { id: string; path: string }[] };
      const entry = mutation.entries?.[0];
      return {
        ...emptyLibrary(),
        recordings: entry ? [{ ...entry, display_name: null }] : [],
      } as never;
    }
    return undefined as never;
  });
});

it('ties speaker changes to the capture clock and archives the WAV without starting the old player', async () => {
  const meeting = useMeetingStore();
  await meeting.open();
  expect(invoke).not.toHaveBeenCalledWith('meeting_start', expect.anything());
  await meeting.start('Customer review', 'teams', null, 'default-output');
  const id = meeting.record!.id;
  const person = meeting.addPerson('Ann', 'support')!;
  emit({ payload: { id: 'old-session', ended: true } });
  expect(meeting.phase).toBe('recording');
  emit({ payload: { id, progress: { elapsed: 3.2, mic: 0.1, system: 0.2 } } });
  meeting.markSpeaker(person);
  await meeting.control('pause');
  meeting.markSpeaker(null);
  expect(meeting.record?.marks).toEqual([{ time: 3.2, person }]);
  await meeting.control('stop');
  emit({ payload: { id, ended: true } });
  expect(meeting.phase).toBe('review');
  expect(meeting.archive[0].duration).toBe(3.2);
  await meeting.registerRecording(meeting.record!);
  expect(invoke).toHaveBeenCalledWith('library_mutate', expect.objectContaining({
    mutation: expect.objectContaining({ type: 'add_recordings', entries: [expect.objectContaining({ path: '/meetings/record.wav' })] }),
  }));
  expect(vi.mocked(invoke).mock.calls.some(([name]) => name.startsWith('player_') || name === 'summary_generate')).toBe(false);
});

it('checks both meters without saving, transcribing or adding a library entry', async () => {
  const meeting = useMeetingStore();
  await meeting.open();
  await meeting.startAudioCheck('Studio Mic', 'input:BoomAudio');
  const id = meeting.audioCheck!.id;
  expect(invoke).toHaveBeenCalledWith('meeting_start', {
    id, microphone: 'Studio Mic', source: 'input:BoomAudio', checkOnly: true,
  });
  emit({ payload: { id: 'stale', progress: { elapsed: 1, mic: 1, system: 1 } } });
  emit({ payload: { id, progress: { elapsed: 2, mic: 0.3, system: 0 } } });
  emit({ payload: { id, progress: { elapsed: 3, mic: 0, system: 0.6 } } });
  emit({ payload: { id, ended: true } });
  expect(meeting.audioCheck).toMatchObject({ phase: 'finished', micPeak: 0.3, systemPeak: 0.6 });
  expect(meeting.record).toBeNull();
  expect(vi.mocked(invoke).mock.calls.some(([name]) =>
    ['meeting_save', 'meeting_transcribe', 'library_mutate'].includes(name),
  )).toBe(false);
});


it('labels a matching line after pairing and preserves a user correction on later caption revisions', async () => {
  const meeting = useMeetingStore();
  await meeting.open();
  await meeting.start('Guest review', 'meet', null, 'input:BoomAudio');
  const record = meeting.record!;
  record.lines.push({ id: 'a', person: null, group: null, start: 8, end: 10, text: 'Please send the report on Friday' });
  await meeting.pairCaptions();
  const event = { id: record.id, elapsed: 12, captions: [
    { id: 'cue', speaker: 'Ann', text: 'Please send the report on Friday' },
  ] };
  captions(event);
  expect(record.lines[0].speakerSource).toBe('meet');
  expect(record.people.find(p => p.id === record.lines[0].person)?.name).toBe('Ann');
  meeting.editSpeaker('a', null, true);
  captions({ ...event, elapsed: 13 });
  expect(record.lines[0]).toMatchObject({ person: null, speakerSource: 'manual' });
  await meeting.unpairCaptions();
  expect(meeting.captionCode).toBe('');
  expect(invoke).toHaveBeenCalledWith('meeting_unpair_captions', { id: record.id });
  expect(vi.mocked(invoke).mock.calls.some(([name]) => name.startsWith('summary_'))).toBe(false);
});
