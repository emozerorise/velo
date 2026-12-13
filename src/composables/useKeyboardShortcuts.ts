import { onMounted, onUnmounted } from 'vue';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { usePlayerStore } from '@/stores/playerStore';
import { useTranscriptStore } from '@/stores/transcriptStore';
import { useMeetingStore } from '@/stores/meetingStore';
import { useUpdateStore } from '@/stores/updateStore';
import { useToast } from './useToast';
import { useI18n } from './useI18n';
import { ingestMedia, ingestDirectory, ingestDroppedPaths } from '@/services/mediaIngestion';

export function useKeyboardShortcuts({ register = false }: { register?: boolean } = {}) {
  const player = usePlayerStore();
  const transcript = useTranscriptStore();
  const updates = useUpdateStore();
  const meeting = useMeetingStore();
  const { showToast } = useToast();
  const { t } = useI18n();

  async function openFileDialog(projectId: string | Event | null = null) {
    try {
      const selected = await open({
        multiple: true,
        filters: [
          {
            name: t('dialog.mediaFiles'),
            extensions: [
              'mp4', 'mkv', 'mov', 'avi', 'webm', 'flv', 'm4v', 'ts', 'wmv', 'mpg', 'mpeg', 'vob',
              'mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus',
            ],
          },
        ],
      });

      if (selected) {
        const paths = Array.isArray(selected) ? selected : [selected];
        await ingestMedia(paths, typeof projectId === 'string' ? projectId : null);
      }
    } catch (e) {
      console.error('Failed to open file dialog:', e);
    }
  }

  async function openDirectoryDialog() {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
      });

      if (selected && typeof selected === 'string') {
        await ingestDirectory(selected);
      }
    } catch (e) {
      console.error('Failed to open directory dialog:', e);
    }
  }

  async function toggleFullscreen() {
    try {
      const appWindow = getCurrentWebviewWindow();
      const isFull = await appWindow.isFullscreen();
      await appWindow.setFullscreen(!isFull);
      player.isFullscreen = !isFull;
    } catch (e) {
      console.error('Failed to toggle fullscreen:', e);
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (updates.blocking) {
      e.preventDefault();
      return;
    }
    if (meeting.visible) return;
    // Native controls own their keyboard activation in either workspace mode.
    const target = e.target as HTMLElement | null;
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      target?.isContentEditable ||
      ['BUTTON', 'SELECT', 'A', 'SUMMARY'].includes(target?.tagName ?? '')
    ) {
      return;
    }

    const isCmdOrCtrl = e.metaKey || e.ctrlKey;

    if (isCmdOrCtrl && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      if (e.shiftKey) {
        void openDirectoryDialog();
      } else {
        void openFileDialog();
      }
      return;
    }

    switch (e.code) {
      case 'Space':
        e.preventDefault();
        player.togglePlay();
        break;

      case 'ArrowLeft':
        e.preventDefault();
        if (e.shiftKey) {
          player.seek(-30, true);
          showToast(t('toast.seekBackward', { seconds: 30 }), 1500, 'seek');
        } else {
          player.seek(-5, true);
          showToast(t('toast.seekBackward', { seconds: 5 }), 1500, 'seek');
        }
        break;

      case 'ArrowRight':
        e.preventDefault();
        if (e.shiftKey) {
          player.seek(30, true);
          showToast(t('toast.seekForward', { seconds: 30 }), 1500, 'seek');
        } else {
          player.seek(5, true);
          showToast(t('toast.seekForward', { seconds: 5 }), 1500, 'seek');
        }
        break;

      case 'ArrowUp':
        e.preventDefault();
        player.setVolume(Math.min(100, player.volume + 5));
        showToast(t('toast.volume', { percent: Math.round(player.volume) }));
        break;

      case 'ArrowDown':
        e.preventDefault();
        player.setVolume(Math.max(0, player.volume - 5));
        showToast(t('toast.volume', { percent: Math.round(player.volume) }));
        break;

      case 'KeyM':
        e.preventDefault();
        player.toggleMute();
        showToast(player.muted ? t('toast.muted') : t('toast.unmuted'));
        break;

      case 'KeyT':
        e.preventDefault();
        transcript.togglePanel();
        break;

      case 'KeyF':
        e.preventDefault();
        void toggleFullscreen();
        break;

      case 'BracketLeft': {
        e.preventDefault();
        const newSpeed = Math.max(0.25, Math.round((player.speed - 0.25) * 100) / 100);
        player.setSpeed(newSpeed);
        showToast(t('toast.speed', { speed: newSpeed }));
        break;
      }

      case 'BracketRight': {
        e.preventDefault();
        const newSpeed = Math.min(3.0, Math.round((player.speed + 0.25) * 100) / 100);
        player.setSpeed(newSpeed);
        showToast(t('toast.speed', { speed: newSpeed }));
        break;
      }
    }
  }

  // Buttons reuse the actions, but only App owns the global listener. Auto-hide
  // remounts the controls, so registering in every consumer multiplies seeks.
  if (register) {
    let stopDrop: (() => void) | undefined;
    let disposed = false;
    onMounted(async () => {
      try {
        const unlisten = await getCurrentWebviewWindow().onDragDropEvent(event => {
          if (!meeting.visible && event.payload.type === 'drop') void ingestDroppedPaths(event.payload.paths).catch(() => showToast(t('library.playError')));
        });
        if (disposed) unlisten(); else stopDrop = unlisten;
      } catch { /* Non-native previews do not expose drag/drop. */ }
    });
    onUnmounted(() => { disposed = true; stopDrop?.(); });
    onMounted(() => window.addEventListener('keydown', handleKeyDown));
    onUnmounted(() => window.removeEventListener('keydown', handleKeyDown));
  }

  return {
    openFileDialog,
    openDirectoryDialog,
    toggleFullscreen,
  };
}
