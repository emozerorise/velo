<template>
  <aside
    ref="panel"
    class="reading-sidebar bg-[#f3f5fa] dark:bg-chrome border-r border-fg/10 flex flex-col shrink-0"
    :class="{ 'is-open': open, 'reader-sidebar': reader, 'mac': mac }"
    :aria-label="t('library.title')"
    :role="modal ? 'dialog' : undefined"
    :aria-modal="modal ? true : undefined"
    @keydown="panelKey"
  >
    <div
      data-tauri-drag-region
      class="brand h-[88px] shrink-0 flex items-center gap-3 px-5 pt-5"
    >
      <button
        v-if="reader && !workspace.narrow"
        class="ml-auto p-2 rounded-lg text-fg/65 hover:bg-fg/5"
        :aria-label="t('reader.collapse')"
        :title="t('reader.collapse')"
        @click="emit('collapse')"
      >
        <PanelLeft class="size-4" />
      </button>
      <button
        v-else
        class="sidebar-close ml-auto p-2 rounded-lg text-fg/60 hover:bg-fg/5 focus-visible:ring-2 focus-visible:ring-accent"
        :aria-label="t('workspace.closePlaylist')"
        @click="emit('close')"
      >
        <X class="w-4 h-4" />
      </button>
      <button
        type="button" class="sidebar-brand order-first rounded-lg focus-visible:ring-2 focus-visible:ring-accent"
        :aria-label="'Velo · ' + t('reader.home')" :title="t('reader.home')"
        data-testid="home-logo" @click="emit('home')">
        <VeloBrand />
      </button>
    </div>
    <div :class="reader ? 'mx-2.5' : 'mx-4 mb-1'" class="shrink-0">
      <button type="button" class="sidebar-import" data-testid="home-button" :aria-current="home ? 'page' : undefined" @click="emit('home')">
        <House aria-hidden="true" />{{ t('reader.home') }}
      </button>
    </div>
    <div v-if="reader" class="mx-2.5 shrink-0 pb-2 relative" @keydown.esc="if (importOpen) { $event.stopPropagation(); closeImport() }">
      <button class="sidebar-import" @click="emit('close'); emit('live')">
        <Radio />{{ t('meeting.title') }}
      </button>
      <button
        ref="importButton" class="sidebar-import" data-testid="reader-import"
        :aria-expanded="importOpen" @click="importOpen = !importOpen">
        <FolderOpen />{{ t('reader.import') }}
      </button>
      <template v-if="importOpen">
        <div class="fixed inset-0 z-10" @click="closeImport" />
        <div class="import-menu" role="group" :aria-label="t('reader.import')">
          <button class="sidebar-import" :title="t('workspace.openFile')" @click="closeImport(); openFileDialog()">
            <FilePlus />{{ t('workspace.openFile') }}<kbd>{{ mac ? '⌘O' : 'Ctrl+O' }}</kbd>
          </button>
          <button class="sidebar-import" :title="t('app.openFolder')" @click="closeImport(); openDirectoryDialog()">
            <FolderOpen />{{ t('app.openFolder') }}<kbd>{{ mac ? '⇧⌘O' : 'Ctrl+Shift+O' }}</kbd>
          </button>
        </div>
      </template>
    </div>
    <div v-else class="mx-4 shrink-0 space-y-1 border-b border-fg/10 pb-3">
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
    <LibraryBrowser :reader="reader" />
    <div v-if="reader" class="settings-row">
      <button @click="emit('close'); settings.openSettings()">
        <Settings />{{ t('topbar.settings') }}
      </button>
      <button :aria-label="t('reader.theme')" :title="t('reader.theme')" @click="toggleTheme">
        <SunMoon />
      </button>
    </div>
    <button
      v-else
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
  House, Radio, PanelLeft, SunMoon, FilePlus,
  FolderOpen,
  Settings,
  X,
} from '@lucide/vue';
import VeloBrand from '@/components/common/VeloBrand.vue';
import LibraryBrowser from '@/components/library/LibraryBrowser.vue';
import { useSettingsStore } from '@/stores/settingsStore';
import { useKeyboardShortcuts } from '@/composables/useKeyboardShortcuts';
import { useI18n } from '@/composables/useI18n';

const props = defineProps<{ open: boolean; reader?: boolean; home?: boolean }>();
const emit = defineEmits<{ close: []; collapse: []; live: []; home: [] }>();
const mac = /Macintosh|Mac OS X/.test(globalThis.navigator?.userAgent ?? '');
const settings = useSettingsStore();
const { openFileDialog, openDirectoryDialog } = useKeyboardShortcuts();
const { t } = useI18n();
const workspace = useWorkspaceStore();
const importOpen = ref(false);
const importButton = ref<HTMLButtonElement>();
function closeImport() {
  importOpen.value = false;
  importButton.value?.focus();
}
function toggleTheme() {
  const current = settings.settings;
  const theme = document.documentElement.classList.contains('light') ? 'dark' : 'light';
  void settings.saveSettings({ ...current, general: { ...current.general, theme } });
}
watch(() => [props.open, props.reader], () => { importOpen.value = false; });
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
  cursor: pointer;
  user-select: none;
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
.reader-sidebar {
  width: clamp(224px, 24.2vw, 268px);
  background: rgb(var(--velo-chrome));
  border-color: rgb(var(--velo-fg)/.07);
}
.reader-sidebar .brand { height: 71px; padding: 0 13px 0 20px; }
.reader-sidebar.mac .brand { padding-top: 20px; }
.reader-sidebar .sidebar-brand { gap: 10px; }
.reader-sidebar .sidebar-import {
  font-size: 14px; font-weight: 480; gap: 11px; min-height: 39px; padding: 5px 11px;
}
.reader-sidebar .sidebar-import svg {
  color: inherit; width: 18px; height: 18px; stroke-width: 1.8;
}
.reader-sidebar .sidebar-import[aria-current='page'],
.reader-sidebar .sidebar-import:hover,.settings-row button:hover { background: rgb(var(--velo-fg)/.06); }
.import-menu {
  position: absolute; z-index: 11; top: calc(100% - 6px); left: 0; right: 0;
  padding: 5px; border: 1px solid rgb(var(--velo-fg)/.12);
  border-radius: 15px; background: rgb(var(--reader-box)); box-shadow: 0 6px 24px #0002;
}
.import-menu kbd { margin-left: auto; font: inherit; font-size: 11px; opacity: .65; }
.settings-row { display: flex; justify-content: space-between; margin: 0 16px; padding: 12px 0; border-top: 1px solid rgb(var(--velo-fg)/.1); }
.settings-row button { display: flex; align-items: center; gap: 8px; border-radius: 9px; padding: 6px; font-size: 14px; }
.settings-row svg { width: 16px; height: 16px; stroke-width: 1.8; }
@media(max-width: 899px) { .reader-sidebar { width: 258px; } }
@media(max-height: 550px) {
  .reader-sidebar .brand { height: 60px; }
  .reader-sidebar .sidebar-import { min-height: 32px; }
  .settings-row { padding: 4px 0; }
}
</style>
