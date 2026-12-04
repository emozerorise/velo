<template>
  <aside
    ref="panel"
    class="reading-sidebar bg-[#f3f5fa] dark:bg-chrome border-r border-fg/10 flex flex-col shrink-0"
    :class="{ 'is-open': open }"
    :aria-label="t('library.title')"
    :role="modal ? 'dialog' : undefined"
    :aria-modal="modal ? true : undefined"
    @keydown="panelKey"
  >
    <div
      data-tauri-drag-region
      class="h-[88px] shrink-0 flex items-center gap-3 px-5 pt-5"
    >
      <span class="sidebar-brand" role="img" aria-label="Velo">
        <span class="sidebar-brand-mark">
          <svg viewBox="0 0 40 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round">
            <path d="M9.6 15v5.2 M14.8 10.8v14.5 M20 16.2v14 M25.2 12.7v12.6 M30.4 15v5.2" />
          </svg>
        </span>
        <svg
          class="sidebar-wordmark"
          viewBox="0 0 86 35"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="3.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M3 9C6 5 8 5 8.6 10L10.5 28Q10.9 32 13 28C19 16 25 7 32 3.5" />
          <path d="M25 23C32 23 41 18.5 38 14.8C35 11.1 26 17.5 26.5 24.6C27 32 36 32 44 23C53 13 61 4 55 3.5C49 3 43 20 45 26.5C47 33 54 29 60 21" />
          <path d="M71 14.8C66 12.6 59 18.5 59 25C59 32 67 32 72 25C75.5 20 74 14 70.5 14.5C68 15 72 23 83 16.5" />
        </svg>
      </span>
      <button
        class="sidebar-close ml-auto p-2 rounded-lg text-fg/60 hover:bg-fg/5 focus-visible:ring-2 focus-visible:ring-accent"
        :aria-label="t('workspace.closePlaylist')"
        @click="emit('close')"
      >
        <X class="w-4 h-4" />
      </button>
    </div>
    <div class="mx-4 shrink-0 space-y-1 border-b border-fg/10 pb-3">
      <button
        class="sidebar-import"
        :title="t('workspace.openFile')"
        :aria-keyshortcuts="mac ? 'Meta+O' : 'Control+O'"
        @click="openFileDialog"
      >
        <FilePlus aria-hidden="true" />
        {{ t('workspace.openFile') }}
        <kbd aria-hidden="true" class="ml-auto font-sans text-sm font-normal text-fg/60">{{ mac ? '⌘O' : 'Ctrl+O' }}</kbd>
      </button>
      <button
        class="sidebar-import"
        :aria-label="t('app.openFolder')"
        :title="t('app.openFolder')"
        :aria-keyshortcuts="mac ? 'Meta+Shift+O' : 'Control+Shift+O'"
        @click="openDirectoryDialog"
      >
        <FolderOpen aria-hidden="true" />
        {{ t('app.openFolder') }}
      </button>
    </div>
    <LibraryBrowser />
    <button
      class="flex items-center gap-3 mx-4 px-1 py-5 text-base text-fg/80 hover:text-accent border-t border-fg/10 focus-visible:ring-2 focus-visible:ring-accent"
      @click="settings.openSettings()"
    >
      <Settings class="w-4 h-4" aria-hidden="true" />{{ t('topbar.settings') }}
    </button>
  </aside>
</template>

<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import {
  FilePlus,
  FolderOpen,
  Settings,
  X,
} from '@lucide/vue';
import LibraryBrowser from '@/components/library/LibraryBrowser.vue';
import { useSettingsStore } from '@/stores/settingsStore';
import { useKeyboardShortcuts } from '@/composables/useKeyboardShortcuts';
import { useI18n } from '@/composables/useI18n';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (event: 'close'): void }>();
const mac = /Macintosh|Mac OS X/.test(globalThis.navigator?.userAgent ?? '');
const settings = useSettingsStore();
const { openFileDialog, openDirectoryDialog } = useKeyboardShortcuts();
const { t } = useI18n();
const workspace = useWorkspaceStore();
const panel = ref<HTMLElement>();
const modal = computed(() => props.open && workspace.narrow);
let previousFocus: HTMLElement | null = null;
function restoreFocus() {
  if (previousFocus?.isConnected) previousFocus.focus();
  previousFocus = null;
}
function controls() {
  return Array.from(panel.value?.querySelectorAll<HTMLElement>('button, input, select, textarea, [href], [tabindex]') ?? [])
    .filter(el => el.tabIndex >= 0 && !el.hasAttribute('disabled') && el.getClientRects().length > 0);
}
function panelKey(event: KeyboardEvent) {
  if (!modal.value || event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();event.stopPropagation();emit('close');
  }
  if (event.key !== 'Tab') return;
  event.preventDefault();event.stopPropagation();
  const items=controls();if (!items.length) return;
  const index=items.indexOf(document.activeElement as HTMLElement);
  items[event.shiftKey ? (index <= 0 ? items.length-1 : index-1) : (index+1)%items.length].focus();
}
watch(modal, async open => {
  if (!open) { restoreFocus();return; }
  previousFocus=document.activeElement as HTMLElement | null;
  await nextTick();if(modal.value) controls()[0]?.focus();
}, {flush:'post'});
onScopeDispose(restoreFocus);
</script>

<style scoped>
.sidebar-brand {
  @apply inline-flex items-center gap-3 text-fg;
  /* Keep the whole lockup inside the draggable title area. */
  pointer-events: none;
  user-select: none;
}
.sidebar-brand-mark {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  color: white;
  background:
    radial-gradient(ellipse at 18% 0%, #58caff 0%, transparent 59%),
    linear-gradient(145deg, #167cff 15%, #244af2 62%, #5532cc);
  box-shadow:
    inset 0 1px 1px rgb(255 255 255 / 45%),
    inset 0 0 0 1px rgb(255 255 255 / 16%),
    inset 0 -2px 4px rgb(18 15 113 / 22%),
    0 3px 9px rgb(35 79 223 / 16%);
}
.sidebar-brand-mark svg {
  width: 100%;
  height: 100%;
}
.sidebar-wordmark {
  width: 76px;
  height: auto;
}
.sidebar-import {
  @apply flex w-full min-h-12 items-center gap-5 rounded-lg px-2 py-2 text-left text-base font-medium text-fg transition-colors hover:bg-accent/10 focus-visible:ring-2 focus-visible:ring-accent;
}
.sidebar-import svg {
  @apply size-6 shrink-0 text-accent;
  stroke-width: 1.6;
}
.reading-sidebar {
  width: 280px;
}
.sidebar-close {
  display: none;
}
@media (max-width: 899px) {
  .reading-sidebar {
    display: none;
  }
  .reading-sidebar.is-open {
    display: flex;
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 5;
    box-shadow: 16px 0 48px rgb(0 0 0 / 0.35);
  }
  .sidebar-close {
    display: block;
  }
}
</style>
