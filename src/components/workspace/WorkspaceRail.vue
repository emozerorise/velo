<template>
  <nav
    :class="horizontal ? 'workspace-tabs' : 'workspace-rail shrink-0 w-20 border-l border-fg/10 bg-surface flex flex-col items-center gap-5 py-5'"
    :aria-label="t('workspace.tools')"
  >
    <button
      v-if="horizontal"
      data-testid="tool-summary"
      aria-controls="workspace-summary"
      :aria-pressed="workspace.view === 'summary' && (!workspace.chatVisible || workspace.chatInline)"
      @click="showSummary"
    >
      <FileText aria-hidden="true" />{{ t('reader.summary') }}
    </button>
    <button
      v-for="tool in tools"
      :key="tool.id"
      :ref="(element) => registerButton(tool.id, element)"
      :data-testid="`tool-${tool.id}`"
      :aria-label="t(tool.label)"
      :title="t(tool.label)"
      :aria-pressed="tool.active"
      :aria-expanded="tool.id === 'transcript' ? undefined : tool.active"
      :aria-controls="tool.controls"
      class="transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      :class="
        horizontal ? tool.id : tool.active
          ? 'w-[52px] h-[52px] grid place-items-center rounded-xl text-accent bg-accent/10'
          : 'w-[52px] h-[52px] grid place-items-center rounded-xl text-fg/45 hover:text-fg hover:bg-fg/5'
      "
      @click="tool.action()"
      @keydown.space.stop.prevent="!$event.repeat && tool.action()"
      @keydown.esc.stop.prevent="closeTool(tool.id, $event)"
    >
      <component :is="horizontal ? tabIcons[tool.id] : tool.icon" class="w-8 h-8" aria-hidden="true" />
      <span v-if="horizontal">{{ t(tool.id === 'chat' ? 'reader.chat' : tool.label) }}</span>
    </button>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { AudioLines, Headphones, FileText, MessageCircle, MonitorPlay } from '@lucide/vue';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useI18n } from '@/composables/useI18n';
import { toolMayClose } from '@/utils/toolKeyboard';
import type { WorkspaceTool } from '@/types/workspace';
defineProps<{ horizontal?: boolean }>();
const tabIcons = { transcript: AudioLines, chat: MessageCircle, player: Headphones };
const workspace = useWorkspaceStore();
function showSummary() {
  workspace.view = 'summary';
  if (!workspace.chatInline) workspace.closeTool('chat');
}
const player = usePlayerStore();
const emit = defineEmits<{ (event: 'welcome-chat'): void }>();
function toggleChat() { if (player.mediaInfo) workspace.toggleChat(); else emit('welcome-chat'); }
const { t } = useI18n();
const buttons = new Map<WorkspaceTool, HTMLElement>();
function registerButton(tool: WorkspaceTool, element: unknown) {
  if (element instanceof HTMLElement) buttons.set(tool, element);
  else buttons.delete(tool);
}
function focusTool(tool: WorkspaceTool) {
  buttons.get(tool)?.focus();
}
function closeTool(tool: WorkspaceTool, event: KeyboardEvent) {
  if (!toolMayClose(event)) return;
  workspace.closeTool(tool);
  focusTool(tool);
}
defineExpose({ focusTool });
const tools = computed(
  () =>
    [
      {
        id: 'transcript',
        label: 'transcript.title',
        icon: FileText,
        active: workspace.view === 'transcript',
        controls: 'workspace-transcript',
        action: workspace.toggleTranscript,
      },
      {
        id: 'chat',
        label: 'workspace.chatTitle',
        icon: MessageCircle,
        active: workspace.chatVisible && !workspace.chatInline,
        controls: 'workspace-chat',
        action: toggleChat,
      },
      {
        id: 'player',
        label: 'workspace.playerTitle',
        icon: MonitorPlay,
        active: workspace.playerOpen,
        controls: 'workspace-player',
        action: workspace.togglePlayer,
      },
    ] as const,
);
</script>

<style scoped>
.workspace-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: 1;
}
.workspace-tabs button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  padding: 6px 11px;
  gap: 7px;
  border-radius: 9px;
  font-size: 13.5px;
  white-space: nowrap;
  color: rgb(var(--velo-fg) / .61);
}
.workspace-tabs button:hover, .workspace-tabs [aria-pressed="true"] {
  color: rgb(var(--velo-fg));
  background: rgb(var(--velo-fg) / .06);
}
.workspace-tabs [aria-pressed="true"] { font-weight: 550; }
.workspace-tabs svg { width: 16px; height: 16px; stroke-width: 1.8; }
.workspace-tabs .player {
  margin-left: auto;
  border: 1px solid rgb(var(--velo-fg) / .16);
  border-radius: 19px;
  color: rgb(var(--velo-fg));
}
.player svg { color: rgb(var(--velo-accent)); }
@media (max-width: 759px) {
  .workspace-tabs button { padding-inline: 8px; }
  .workspace-tabs button:not(.player) svg, .player span { display: none; }
}
@media (max-width: 470px) {
  .workspace-tabs .transcript span, .workspace-tabs .chat span { display: none; }
  .workspace-tabs button:not(.player) svg { display: block; }
}
</style>
