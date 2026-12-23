<template>
  <div
    :class="{ docked }"
    class="rounded-3xl border border-fg/15 focus-within:ring-2 focus-within:ring-accent/60 bg-fg/[0.025] p-4 sm:p-5 shadow-[0_4px_24px_rgb(0_0_0/0.06)]"
  >
    <div v-if="excerpt" class="flex gap-2 items-center mb-2 rounded-xl bg-fg/5 px-3 py-2 text-sm">
      <Quote class="size-4 text-accent shrink-0" /><span
        class="truncate select-text"
        :title="excerpt"
        >{{ excerpt }}</span
      >
      <button class="ml-auto p-1" :aria-label="t('reader.remove')" @click="emit('remove')">
        <X class="size-4" />
      </button>
    </div>
    <textarea
      ref="field"
      data-testid="chat-draft"
      :value="modelValue"
      :aria-label="t('chat.draftLabel')"
      :placeholder="t(docked ? 'reader.question' : 'chat.placeholder')"
      :rows="docked ? 1 : 3"
      class="reading-text block w-full min-h-24 max-h-64 resize-y bg-transparent text-fg/90 placeholder:text-fg/60 focus:outline-none"
      @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
      @compositionstart="composing = true"
      @compositionend="composing = false"
      @keydown.stop="keyDown"
    />
    <div class="flex flex-wrap items-center gap-3 mt-3" :class="{ 'chat-buttons': docked }">
      <template v-if="docked">
        <label class="relative grid place-items-center size-8 rounded-full hover:bg-fg/5">
          <Plus class="size-5" />
          <select
            class="absolute inset-0 w-full opacity-0 cursor-pointer"
            :aria-label="t('reader.add')"
            @change="add"
            @keydown.stop
          >
            <option disabled selected value="">{{ t('reader.add') }}</option>
            <option value="moment">{{ t('reader.ask') }}</option>
            <option value="prompt">{{ t('chat.starterPrompt') }}</option>
          </select>
        </label>
        <button
          class="mr-auto truncate max-w-[50%] text-fg/70 inline-flex items-center gap-1.5 text-xs"
          :title="t('summary.openSettings')"
          @click="emit('settings')"
        >
          <span class="truncate">{{ model || t('summary.openSettings') }}</span
          ><ChevronDown class="size-3.5" />
        </button>
      </template>
      <slot name="dictation" />
      <p v-if="!docked" class="flex-1 min-w-32 text-xs leading-relaxed text-fg/65">
        {{ remoteHost ? t('chat.remote', { host: remoteHost }) : t('chat.local') }}
      </p>
      <button
        v-if="sending"
        type="button"
        data-testid="chat-stop"
        :aria-label="t('chat.stop')"
        class="w-11 h-11 shrink-0 rounded-full border border-fg/20 grid place-items-center text-fg hover:bg-fg/10 focus-visible:outline focus-visible:outline-accent"
        @click="emit('cancel')"
      >
        <Square class="w-4 h-4 fill-current" aria-hidden="true" />
      </button>
      <button
        v-else
        type="button"
        data-testid="chat-send"
        :aria-label="t('chat.send')"
        :disabled="disabled"
        class="w-11 h-11 shrink-0 rounded-full bg-fg text-surface grid place-items-center disabled:opacity-30 hover:brightness-110 focus-visible:outline focus-visible:outline-accent focus-visible:outline-offset-2"
        @click="send"
      >
        <ArrowUp class="w-5 h-5" aria-hidden="true" />
      </button>
    </div>
  </div>
  <p v-if="docked && localFile && !remoteHost" class="local-context" :title="t('chat.local') + ' ' + t('chat.sessionOnly')">
    <LockKeyhole class="size-[13px] shrink-0" />
    <span class="shrink-0">{{ t('reader.local') }} ·</span>
    <span data-testid="reader-file" class="truncate">{{ localFile }}</span>
  </p>
  <p
    v-else-if="docked"
    class="mt-2 text-center text-[11px] leading-relaxed text-fg/60"
    :title="t('chat.sessionOnly')"
  >
    <LockKeyhole v-if="!remoteHost" class="inline size-3 mr-1" />{{
      remoteHost ? t('chat.remote', { host: remoteHost }) : t('chat.local')
    }}
  </p>
</template>
<script setup lang="ts">
import { ref, watch, nextTick } from 'vue';
import { ArrowUp, Square, Quote, Plus, X, ChevronDown, LockKeyhole } from '@lucide/vue';
import { useI18n } from '@/composables/useI18n';
const props = defineProps<{
  modelValue: string;
  model?: string;
  docked?: boolean;
  excerpt?: string;
  disabled: boolean;
  sending: boolean;
  remoteHost: string | null;
  localFile?: string;
}>();
const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void;
  (event: 'send' | 'settings' | 'moment' | 'prompt' | 'remove'): void;
  (event: 'cancel'): void;
}>();
const { t } = useI18n();
const composing = ref(false);
const field = ref<HTMLTextAreaElement | null>(null);
function add(event: Event) {
  const select = event.target as HTMLSelectElement;
  emit(select.value === 'moment' ? 'moment' : 'prompt');
  select.value = '';
}
watch(
  () => props.modelValue,
  async () => {
    if (!props.docked) return;
    await nextTick();
    const el = field.value;
    if (!el?.style) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  },
);
function send() {
  if (!props.disabled && !props.sending && props.modelValue.trim()) emit('send');
}
function keyDown(event: KeyboardEvent) {
  if (
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.isComposing &&
    !composing.value &&
    event.keyCode !== 229
  ) {
    event.preventDefault();
    send();
  }
}
defineExpose({ focus: () => field.value?.focus() });
</script>

<style scoped>
.docked {
  background: rgb(var(--reader-box));
  border: 1px solid rgb(var(--velo-fg) / 0.14);
  padding: 10px 12px 9px;
  border-radius: 26px;
  box-shadow: 0 2px 8px #0000000b, 0 5px 25px #00000008;
}
.docked:focus-within {
  border-color: rgb(var(--velo-fg)/.32);
  box-shadow: 0 3px 15px #0000000b;
}
.local-context {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  font-size: 11.5px;
  color: rgb(var(--velo-fg)/.61);
  margin-top: 6px;
}
.docked textarea {
  min-height: 30px;
  max-height: 125px;
  font-size: 16px;
  line-height: 1.6;
  resize: none;
  padding: 2px 7px;
}
.chat-buttons {
  margin-top: 2px;
  gap: 4px;
}
.chat-buttons button.mr-auto {
  border-radius: 9px;
  font-size: 12.5px;
  padding: 0 8px;
  height: 34px;
  color: rgb(var(--velo-fg)/.61);
}
.chat-buttons button.mr-auto:hover { background: rgb(var(--velo-fg)/.06); }
.chat-buttons [data-testid='chat-send']:disabled { opacity: .45; }
.chat-buttons :deep(button.rounded-full) {
  width: 34px;
  height: 34px;
  border: none;
}
.chat-buttons [data-testid='chat-send'] {
  background: rgb(var(--velo-fg));
  color: rgb(var(--velo-surface));
}
.chat-buttons label:focus-within {
  outline: 2px solid rgb(var(--velo-accent));
}
</style>
