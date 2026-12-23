<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from '@/composables/useI18n';
import { useMeetingBotStore } from '@/stores/meetingBotStore';
import { useSummaryStore } from '@/stores/summaryStore';

const { disabled = false } = defineProps<{ disabled?: boolean }>();
const { t } = useI18n();
const bot = useMeetingBotStore();
const summaries = useSummaryStore();
const link = ref('');
const consent = ref(false);
const mode = ref<'audio' | 'captions'>('audio');
</script>

<template>
  <form class="setup-card" data-testid="server-meet-bot" @submit.prevent="bot.start(link, mode)">
    <h2>{{ t('meeting.bot.title') }}</h2>
    <p class="hint">{{ t(mode === 'audio' ? 'asr.live' : 'meeting.bot.description') }}</p>
    <label v-if="!bot.active">{{ t('meeting.bot.link') }}
      <input v-model.trim="link" required maxlength="180" spellcheck="false" placeholder="https://meet.google.com/…" />
    </label>
    <label v-if="!bot.active">{{ t('meeting.bot.mode') }}
      <select v-model="mode">
        <option value="audio">{{ t('meeting.bot.modeAudio') }}</option>
        <option value="captions">{{ t('meeting.bot.modeCaptions') }}</option>
      </select>
    </label>
    <label v-if="!bot.active" class="check">
      <input v-model="consent" type="checkbox" />{{ t(mode === 'audio' ? 'meeting.bot.audioConsent' : 'meeting.bot.consent') }}
    </label>
    <button v-if="!bot.active" class="action justify-center px-4 py-2.5" :disabled="disabled || !consent || !link">
      {{ t(mode === 'audio' ? 'asr.start' : 'meeting.bot.start') }}
    </button>
    <button v-if="bot.job?.phase === 'ready'" type="button" class="plain" :disabled="summaries.isRunning" @click="bot.openSummary()">
      {{ t('meeting.bot.open') }}
    </button>
    <p v-if="bot.job?.phase === 'waiting'" class="hint" role="status">
      {{ t(bot.job.mode === 'audio' ? 'meeting.bot.audioWaiting' : 'meeting.bot.waiting') }}
    </p>
    <p v-if="bot.job?.phase === 'listening' && bot.job.mode === 'audio' && !bot.job.voicedFrames" class="hint" role="status">
      {{ t('meeting.bot.waitingVoice') }}
    </p>
    <p v-else-if="bot.job?.phase === 'listening'" class="hint" role="status">
      {{ t(bot.job.mode === 'audio' ? 'meeting.bot.audioListening' : 'meeting.bot.listening', { count: bot.job.count ?? 0 }) }}
    </p>
    <p v-if="bot.job?.phase === 'processing'" class="hint" role="status">{{ t('meeting.bot.audioProcessing') }}</p>
    <p v-if="bot.error === 'no_live_audio'" class="text-danger text-sm" role="alert">
      {{ t('meeting.bot.noVoice') }}
    </p>
    <p v-else-if="bot.error" class="text-danger text-sm" role="alert">
      {{ bot.error === 'no_captions' ? t('meeting.bot.empty') : t('meeting.bot.error', { code: bot.error }) }}
    </p>
    <div v-if="bot.active && !bot.starting" class="flex flex-wrap gap-3">
      <button type="button" class="plain" :disabled="bot.finishing || bot.job?.phase === 'processing' || (!bot.job?.count && !bot.job?.voicedFrames)" @click="bot.finish('finish')">
        {{ t('meeting.bot.finish') }}
      </button>
      <button type="button" class="plain" :disabled="bot.finishing || bot.job?.phase === 'processing'" @click="bot.finish('cancel')">
        {{ t('meeting.bot.cancel') }}
      </button>
    </div>
  </form>
</template>

<style scoped>
.setup-card { @apply mb-4; }
h2 { @apply text-lg font-semibold; }
label:not(.check) { @apply grid gap-1.5 text-xs font-semibold; }
input:not([type="checkbox"]), select { @apply w-full min-w-0 bg-chrome border border-fg/15 text-fg px-2.5 py-2 rounded-lg outline-none focus:border-accent; }
.check { @apply inline-flex items-center gap-2 text-fg/75 text-xs; }
.hint { @apply text-xs leading-relaxed text-fg/60; }
.action { @apply rounded-full text-surface font-medium bg-fg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed; }
.plain { @apply rounded-lg px-2 py-1.5 text-sm text-fg/75 hover:bg-fg/5 focus-visible:outline-accent disabled:opacity-45; }
</style>
