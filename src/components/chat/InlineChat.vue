<template>
  <section
    id="workspace-chat"
    :class="docked ? 'meeting-chat' : 'w-full max-w-[58rem] mx-auto px-5 sm:px-8 py-8 space-y-5'"
    :aria-label="t('workspace.chatTitle')"
  >
    <div
      v-show="!docked || visible"
      ref="history"
      :class="docked ? 'chat-scroll' : 'space-y-5'"
      @scroll="docked && measure()"
    >
      <header
        v-show="!docked || !chat.messages.length"
        ref="heading"
        class="flex items-center gap-3 border-t border-fg/10 pt-7"
      >
        <AudioLines class="w-5 h-5 text-accent" aria-hidden="true" />
        <h2 class="text-lg font-semibold text-fg/90">
          {{ t('workspace.chatTitle') }}
        </h2>
        <button
          data-testid="close-chat"
          class="ml-auto p-2 rounded-lg text-fg/60 hover:text-fg focus-visible:outline focus-visible:outline-accent"
          :aria-label="t('chat.close')"
          @click="emit('close')"
        >
          <X class="w-4 h-4" aria-hidden="true" />
        </button>
      </header>
      <template v-if="!chat.messages.length">
        <h3 class="text-xl sm:text-[22px] font-semibold tracking-tight text-fg/90">
          {{ t('chat.explore') }}
        </h3>
        <p class="text-base leading-relaxed text-fg/60">
          {{ t('chat.exploreHint') }}
        </p>
        <div v-if="!docked" class="flex flex-wrap gap-2">
          <button
            v-for="starter in starters"
            :key="starter.id"
            :data-testid="`starter-${starter.id}`"
            class="px-4 py-3 rounded-xl border border-fg/10 text-sm text-fg/70 hover:bg-accent/[0.06] hover:border-accent/25 focus-visible:outline focus-visible:outline-accent"
            @click="choose(t(starter.prompt))"
          >
            {{ t(starter.label) }}
          </button>
        </div>
      </template>
      <div class="space-y-7 select-text">
        <ChatMessage
          v-for="message in chat.messages"
          :key="message.id"
          :message="message"
          @prompt="reviewPrompt"
        />
      </div>
    </div>
    <div :class="docked ? 'chat-footer' : 'space-y-5'">
      <div
        v-if="
          docked &&
          !chat.excerpt &&
          !replacement &&
          !chat.draft &&
          !chat.isRunning &&
          (!visible || !chat.messages.length)
        "
        class="quick"
      >
        <button
          v-for="starter in suggestions"
          :key="starter.id"
          :data-testid="'starter-' + starter.id"
          @click="choose(t(starter.prompt))"
        >
          <component :is="starter.icon" class="size-4" />{{ t(starter.label) }}
        </button>
      </div>
      <div
        v-if="replacement !== null"
        role="group"
        :aria-label="t('chat.replaceQuestion')"
        class="flex flex-wrap items-center gap-3 rounded-xl border border-accent/20 p-3 text-sm"
      >
        <p class="flex-1 text-fg/70">{{ t('chat.replaceQuestion') }}</p>
        <button
          data-testid="keep-draft"
          class="text-fg/65 p-2 rounded-lg hover:bg-fg/5"
          @click="replacement = null"
        >
          {{ t('chat.keepDraft') }}</button
        ><button
          data-testid="replace-draft"
          class="text-accent p-2 rounded-lg hover:bg-accent/10"
          @click="replace"
        >
          {{ t('chat.replaceDraft') }}
        </button>
      </div>
      <button
        v-if="unread"
        data-testid="chat-latest"
        class="text-sm text-accent border border-accent/20 rounded-full px-4 py-2"
        @click="latest"
      >
        {{ t('chat.latest') }}
      </button>
      <p v-if="chat.preparing" role="status" class="text-sm text-fg/60">
        {{ t('chat.preparing') }}
      </p>
      <template v-else>
        <p v-if="!chat.status?.has_transcript" class="text-sm leading-relaxed text-fg/60">
          {{ t('chat.needsTranscript') }}
          <button class="text-accent underline" @click="emit('transcript')">
            {{ t('transcript.title') }}
          </button>
        </p>
        <p
          v-if="
            !chat.status?.configured ||
            (chat.status.provider === 'deepseek' && !chat.status.has_key)
          "
          class="text-sm text-fg/60"
        >
          {{ t('chat.needsModel') }}
          <button class="text-accent underline" @click="settings.openSettings('ai')">
            {{ t('summary.openSettings') }}
          </button>
        </p>
        <p v-if="summaries.isRunning" role="status" class="text-sm text-fg/60">
          {{ t('chat.summaryBusy') }}
        </p>
        <p
          v-if="chat.errorCode"
          :role="chat.errorCode === 'cancelled' ? 'status' : 'alert'"
          class="text-sm text-danger"
        >
          {{ t(`chat.error.${chat.errorCode}`) }}
          <button
            v-if="chat.messages.length"
            data-testid="chat-retry"
            :disabled="chat.isRunning || chat.dictationBusy"
            class="text-accent underline ml-2 disabled:opacity-40"
            @click="chat.retry()"
          >
            {{ t('chat.retry') }}
          </button>
        </p>
        <p v-if="chat.draftTooLong" role="alert" class="text-sm text-danger">
          {{ t('chat.tooLong') }}
        </p>
        <div v-if="!docked" class="flex items-center gap-2 text-xs text-fg/60">
          <FileAudio class="w-4 h-4" aria-hidden="true" /><span class="truncate">{{
            player.mediaInfo?.file_name
          }}</span
          ><span v-if="chat.status" class="ml-auto truncate font-mono"
            >{{ chat.status.model }} · {{ providerHost(chat.status.base_url) }}</span
          >
        </div>
        <ChatComposer
          ref="composer"
          :docked="docked"
          :model="chat.status?.model"
          :local-file="chat.status?.configured && chat.status.remote === false ? player.mediaInfo?.file_name : undefined"
          :excerpt="chat.excerpt"
          :model-value="chat.draft"
          :disabled="!chat.canSend"
          :sending="chat.isRunning"
          :remote-host="chat.status?.remote ? providerHost(chat.status.base_url) : null"
          @remove="chat.attachExcerpt()"
          @settings="settings.openSettings('ai')"
          @moment="emit('moment')"
          @prompt="choose(t('chat.askPrompt'))"
          @update:model-value="chat.setDraft"
          @send="send"
          @cancel="chat.cancel()"
          ><template #dictation
            ><slot name="dictation"><DictationControl @focus="composer?.focus()" /></slot></template
        ></ChatComposer>
      </template>
      <p v-if="!docked" class="text-xs text-fg/60 leading-relaxed">
        {{ t('chat.sessionOnly') }}
      </p>
    </div>
    <SummaryPromptEditor :open="promptOpen" :initial-draft="prompt" @close="promptOpen = false" />
  </section>
</template>
<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue';
import { AudioLines, FileAudio, X, ListChecks, CircleHelp, Mail } from '@lucide/vue';
import ChatMessage from './ChatMessage.vue';
import ChatComposer from './ChatComposer.vue';
import DictationControl from './DictationControl.vue';
import SummaryPromptEditor from '@/components/transcript/SummaryPromptEditor.vue';
import { useChatStore } from '@/stores/chatStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useSummaryStore } from '@/stores/summaryStore';
import { useI18n } from '@/composables/useI18n';
import { providerHost } from '@/utils/providerLocation';
const props = defineProps<{
  visible: boolean;
  docked?: boolean;
  inlineOnly?: boolean;
  scrollElement?: HTMLElement | null;
}>();
const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'moment'): void;
  (event: 'sent'): void;
  (event: 'transcript'): void;
}>();
const { t } = useI18n();
const chat = useChatStore();
const player = usePlayerStore();
const settings = useSettingsStore();
const summaries = useSummaryStore();
const replacement = ref<string | null>(null);
const prompt = ref('');
const promptOpen = ref(false);
const heading = ref<HTMLElement | null>(null);
const composer = ref<InstanceType<typeof ChatComposer> | null>(null);
const unread = ref(false);
let atBottom = true;
const starters = [
  { id: 'actions', label: 'chat.starterActions', prompt: 'chat.askActions' },
  { id: 'unclear', label: 'chat.starterUnclear', prompt: 'chat.askUnclear' },
  { id: 'prompt', label: 'chat.starterPrompt', prompt: 'chat.askPrompt' },
] as const;
const history = ref<HTMLElement | null>(null);
const suggestions = [
  { ...starters[0], label: 'reader.tasks', icon: ListChecks },
  { ...starters[1], label: 'reader.unclear', icon: CircleHelp },
  { id: 'email', label: 'reader.email', prompt: 'reader.askEmail', icon: Mail },
] as const;
function send() {
  if (!chat.canSend) return;
  if (props.docked) {
    emit('sent');
    atBottom = true;
  }
  void chat.send();
}
function choose(text: string) {
  if (chat.draft.trim() && chat.draft !== text) replacement.value = text;
  else {
    chat.setDraft(text);
    composer.value?.focus();
  }
}
function replace() {
  if (replacement.value !== null) chat.setDraft(replacement.value);
  replacement.value = null;
  composer.value?.focus();
}
function reviewPrompt(text: string) {
  if (!promptOpen.value) {
    prompt.value = text;
    promptOpen.value = true;
  }
}
function latest() {
  const element = props.docked ? history.value : props.scrollElement;
  if (element) element.scrollTop = element.scrollHeight;
  atBottom = true;
  unread.value = false;
}
function measure() {
  const el = props.docked ? history.value : props.scrollElement;
  if (el) atBottom = el.scrollHeight - el.clientHeight - el.scrollTop <= 48;
  if (atBottom) unread.value = false;
}
watch(
  () => props.scrollElement,
  (element, previous) => {
    previous?.removeEventListener('scroll', measure);
    element?.addEventListener('scroll', measure, { passive: true });
    measure();
  },
  { immediate: true },
);
onScopeDispose(() => props.scrollElement?.removeEventListener('scroll', measure));
watch(
  () => [props.visible && !props.inlineOnly, chat.path] as const,
  async ([visible, path]) => {
    if (!visible || !path) return;
    await nextTick();
    if (!props.visible || props.inlineOnly || chat.path !== path) return;
    if (props.docked && chat.messages.length) latest();
    else heading.value?.scrollIntoView({ block: 'start' });
  },
  { immediate: true },
);
const lastUpdate = computed(() => {
  const last = chat.messages[chat.messages.length - 1];
  return `${chat.path}:${chat.messages.length}:${last?.text.length}:${last?.status}`;
});
watch(lastUpdate, async () => {
  const follow = atBottom;
  await nextTick();
  if (!props.visible || !chat.messages.length) return;
  if (follow) latest();
  else unread.value = true;
});
watch(
  () => chat.path,
  () => {
    replacement.value = null;
    promptOpen.value = false;
    unread.value = false;
  },
);
defineExpose({ focusComposer: () => composer.value?.focus() });
</script>

<style scoped>
.meeting-chat {
  display: contents;
}
.chat-scroll,
.chat-footer {
  width: 100%;
  padding: 10px var(--reader-pad) 19px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.chat-scroll,
.chat-footer {
  background: rgb(var(--velo-surface));
}
.chat-footer { padding-block: 7px 12px; }
.chat-scroll {
  flex: 1;
  min-height: 0;
  padding-block: 18px 30px;
  padding-inline: 24px;
  container: chat / inline-size;
}
.chat-scroll > * {
  max-width: 750px;
  margin-inline: auto;
}
/* Let tables and their headings use the free space beside the reading column. */
@container chat (width > 750px) {
  .chat-scroll :deep(.answer-table),
  .chat-scroll :deep(.chat-answer-heading:has(+ .answer-table)) {
    margin-inline: max(-165px, calc(375px - 50cqw));
  }
}
.chat-scroll > header {
  padding: 10px 0;
  border: 0;
}
.chat-scroll > h3 {
  font-size: 22px;
  margin-block: 12px;
}
.chat-footer {
  order: 3;
  max-height: 46%;
  flex: none;
  font-size: 13px;
  position: relative;
}
.chat-footer > p:not(.local-context) {
  margin-block: 4px;
  font-size: 12px;
}
.quick {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.quick svg { width: 15px; height: 15px; color: rgb(var(--velo-fg)/.61); }
.quick button {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 33px;
  line-height: 1.45;
  padding: 6px 12px;
  border: 1px solid rgb(var(--velo-fg) / 0.12);
  border-radius: 24px;
  color: rgb(var(--velo-fg) / 0.8);
}
.quick button:hover {
  background: rgb(var(--velo-fg) / 0.06);
}
@media (max-width: 1060px), (max-height: 650px) {
  .chat-scroll,
  .chat-footer {
    padding-block: 6px;
  }
  .quick button {
    font-size: 12px;
    padding: 5px 9px;
  }
}
@media (max-height: 600px) {
  .quick {
    display: none;
  }
}
@media (max-height: 510px) {
  .chat-footer {
    max-height: 34%;
  }
}
</style>
