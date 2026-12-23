import { beforeEach, expect, it, vi } from 'vitest';
import { createPinia, getActivePinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { mountView } from './helpers/mountView';
import SpeechInstaller from '@/components/transcript/SpeechInstaller.vue';
import { transcriptService } from '@/services/transcriptService';
import { useTranscriptStore } from '@/stores/transcriptStore';

function setup() {
  const store = useTranscriptStore();
  const status = { ready: false, typhoon_ready: false, model_path: null,
    model_name: 'test', model_bytes: 574041195, downloading: false, model_managed: false };
  store.engine = { ...status };
  vi.spyOn(store, 'generate');
  vi.spyOn(transcriptService, 'engineStatus').mockImplementation(async () => ({ ...status }));
  vi.spyOn(transcriptService, 'profile').mockRejectedValue('no profile');
  const download = vi.spyOn(transcriptService, 'downloadModel').mockImplementation(async edge => {
    if (edge) status.typhoon_ready = true;
    else status.ready = true;
  });
  const view = mountView(SpeechInstaller, { home: true }, getActivePinia()!);
  return { store, status, download, view };
}

beforeEach(() => {
  vi.restoreAllMocks();
  setActivePinia(createPinia());
});

it('installs both in order on one explicit click and never starts transcription', async () => {
  const { store, download, view } = setup();
  expect(download).not.toHaveBeenCalled();
  view.find('install-both').trigger('click');
  await store.installModels(['typhoon']);
  await vi.waitFor(() => expect(store.isDownloading).toBe(false));
  expect(download.mock.calls).toEqual([[false], [true]]);
  expect(store.engine?.typhoon_ready && store.engine.ready).toBe(true);
  expect(store.generate).not.toHaveBeenCalled();
  view.unmount();
});

it('retries just the missing model after a failed second download', async () => {
  const { store, status, download, view } = setup();
  download.mockImplementationOnce(async () => { status.ready = true; })
    .mockRejectedValueOnce({ details: 'offline' });
  await store.installModels(['whisper', 'typhoon']);
  expect(store.failedInstall).toBe('typhoon');
  expect(store.modelError).toBe('offline');
  view.find('install-typhoon').trigger('click');
  await vi.waitFor(() => expect(store.isDownloading).toBe(false));
  expect(download.mock.calls).toEqual([[false], [true], [true]]);
  expect(store.modelError).toBeNull();
  view.unmount();
});

it('cancels the entire queue and does not show a failure on deliberate cancellation', async () => {
  const { store, download, view } = setup();
  let stop!: () => void;
  download.mockImplementationOnce(() => new Promise<void>((_, reject) => {
    stop = () => reject('cancelled');
  }));
  vi.spyOn(transcriptService, 'cancelDownload').mockImplementation(async () => stop());
  const pending = store.installModels(['whisper', 'typhoon']);
  await vi.waitFor(() => expect(download).toHaveBeenCalledOnce());
  store.downloadTotal = 100;
  store.downloaded = 50;
  await nextTick();
  expect(view.nodes().find(node => node.tagName === 'PROGRESS')?.props.value).toBe(50);
  view.find('cancel-install').trigger('click');
  await pending;
  expect(download).toHaveBeenCalledOnce();
  expect(store.isDownloading).toBe(false);
  expect(store.modelError).toBeNull();
  view.unmount();
});

it('skips existing models even if asked to install both', async () => {
  const { store, status, download, view } = setup();
  status.typhoon_ready = true;
  await store.refreshEngine();
  await store.installModels(['whisper', 'typhoon']);
  await store.installModels(['whisper', 'typhoon']);
  expect(download.mock.calls).toEqual([[false]]);
  view.unmount();
});
