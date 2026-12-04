import { afterEach, expect, it, vi } from 'vitest';
const { check, getVersion, getIdentifier } = vi.hoisted(() => ({ check: vi.fn(), getVersion: vi.fn(), getIdentifier: vi.fn(async () => 'com.velo.player') }));
vi.mock('@tauri-apps/plugin-updater', () => ({ check }));
vi.mock('@tauri-apps/api/app', () => ({ getVersion, getIdentifier }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: vi.fn() }));
import { updateService } from '@/services/updateService';
afterEach(() => { vi.unstubAllEnvs(); check.mockReset(); });
it('invokes the native updater for a stable Windows build', async () => {
  vi.stubEnv('TAURI_ENV_PLATFORM', 'windows');
  getVersion.mockResolvedValue('0.9.0');
  await updateService.check();
  expect(check).toHaveBeenCalledTimes(1);
});
it('never calls the updater from a prerelease, even for a manual check', async () => {
  getVersion.mockResolvedValue('0.9.0-beta.1');
  expect(await updateService.check()).toBeNull();
  expect(check).not.toHaveBeenCalled();
});
it('keeps Windows Preview isolated even when built with a stable version', async () => {
  vi.stubEnv('TAURI_ENV_PLATFORM', 'windows');
  getVersion.mockResolvedValue('0.10.0');
  getIdentifier.mockResolvedValueOnce('com.velo.preview');
  expect(await updateService.check()).toBeNull();
  expect(check).not.toHaveBeenCalled();
});
