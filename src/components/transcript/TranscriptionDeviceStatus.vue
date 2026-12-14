<template>
  <div
    v-if="source || device || result"
    role="status"
    class="flex flex-wrap items-center gap-x-5 gap-y-1 bg-surface shrink-0 px-6 py-2 text-xs border-b border-fg/10 text-fg/60 tabular-nums"
    :title="t('run.hint')"
  >
    <span v-if="source" class="break-all">
      {{ t('run.transcript') }} · <bdi class="font-medium text-fg/90">{{ model }}</bdi>
      <template v-if="run"> · {{ duration(run.elapsed_ms) }}</template>
    </span>
    <span v-if="device" :class="{ 'text-amber-500': device.fallback }">{{ label }}</span>
    <span v-if="run" :class="{ 'text-amber-500': run.model_fallback }">{{ reason }}</span>
    <span v-if="result" class="break-all">
      {{ t('run.summary') }} · <bdi class="font-medium text-fg/90">{{ result.model }}</bdi>
      <template v-if="result.elapsed_ms != null"> · {{ duration(result.elapsed_ms) }}</template>
    </span>
    <strong v-if="total != null" class="text-accent" data-testid="run-total">
      {{ t('run.total') }} · {{ duration(total) }}
    </strong>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import { useTranscriptStore } from '@/stores/transcriptStore';
import { useSummaryStore } from '@/stores/summaryStore';
import { useI18n } from '@/composables/useI18n';

const store = useTranscriptStore();
const summaries = useSummaryStore();
const { t } = useI18n();
const source = computed(() => store.transcript);
const run = computed(() => source.value?.run);
const device = computed(() => store.execution);
const model = computed(() => {
  const name = source.value?.model;
  if (name === 'typhoon-edge-33m') return 'Typhoon Edge 33M';
  if (name === 'ggml-large-v3-turbo-q5_0.bin') return 'Whisper Turbo Q5';
  return name;
});
const result = computed(() => summaries.isRunning || summaries.isStale ? null : summaries.summary);
const total = computed(() => {
  const saved = result.value;
  if (!run.value || saved?.elapsed_ms == null || saved.path !== source.value?.path ||
      saved.source_created_at !== source.value?.created_at) return null;
  return saved.elapsed_ms + run.value.elapsed_ms;
});
function duration(ms: number) {
  if (ms < 60000) return t('run.seconds', { n: (ms / 1000).toFixed(2) });
  const seconds = Math.round(ms / 1000);
  return t('run.minutes', { m: Math.floor(seconds / 60), s: seconds % 60 });
}
const reason = computed(() => {
  const stats = run.value;
  if (!stats) return '';
  if (stats.model_fallback) return t('run.fallback');
  if (stats.mode !== 'auto') return t(`run.${stats.mode}`);
  if (stats.requested_language !== 'th') return t('run.language');
  if (source.value?.model === 'typhoon-edge-33m') return t('run.thai');
  return t(device.value?.device === 'gpu' ? 'run.gpu' : 'run.whisper');
});
const label = computed(() => {
  if (device.value?.fallback === 'no_gpu') return t('transcript.device.noGpu');
  if (device.value?.fallback === 'gpu_failed') return t('transcript.device.gpuFailed');
  return t('transcript.device.used', {
    device: device.value?.device === 'gpu' && device.value.gpu_name
      ? `GPU · ${device.value.gpu_name}`
      : device.value?.device.toUpperCase() ?? '',
  });
});
</script>
