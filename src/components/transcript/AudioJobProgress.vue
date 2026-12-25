<template>
  <div class="job-scroll">
    <section class="job" :aria-label="t('job.flow')">
      <header>
        <div class="symbol">
          <component :is="rows[active].icon" aria-hidden="true" />
        </div>
        <div>
          <p class="muted">{{ formatLabel || t("job.flow") }}</p>
          <h2 role="status">{{ title }}</h2>
        </div>
      </header>
      <ol>
        <li
          v-for="(row, index) in rows"
          :key="row.key"
          :aria-current="index === active ? 'step' : undefined"
          :class="{ active: index === active, done: index < active }"
        >
          <div class="line">
            <span class="number" aria-hidden="true">
              <Check v-if="index < active" class="size-4" />
              <template v-else>{{ index + 1 }}</template>
            </span>
            <span class="name">{{ t(row.key) }}</span>
            <span class="value">{{ valueLabel(index) }}</span>
          </div>
          <div
            class="track"
            role="progressbar"
            :aria-label="t(row.key)"
            :aria-valuenow="percent(index)"
            :aria-valuetext="valueLabel(index)"
          >
            <div
              :class="{ moving: percent(index) === undefined }"
              :style="{
                width:
                  percent(index) === undefined ? '32%' : percent(index) + '%',
              }"
            />
          </div>
          <div v-if="index === active" class="detail">
            <p v-if="index === 1">{{ t("job.local", { model: edge ? "Typhoon Edge" : "Whisper" }) }}</p>
            <p v-if="index === 0 && store.cloud?.partial" class="cloud">
              <CloudDownload
                class="size-4 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              {{ t("job.partial") }}
            </p>
            <p v-if="index === 1">{{ device }}</p>
            <p v-if="index === 2 && parts">{{ t("job.parts") }}</p>
            <p class="time">
              <Clock class="size-4 shrink-0" aria-hidden="true" />
              <StageTime
                :progress="fraction"
                :estimate="active === 2 ? estimate : store.estimate"
              />
            </p>
          </div>
          <p
            v-else-if="index === 1 && index < active && store.execution"
            class="detail"
          >
            {{ device }}
          </p>
        </li>
      </ol>
      <footer>
        <span class="muted">{{
          keepPrevious ? t("summary.progressKeep") : t("summary.runningNote")
        }}</span>
        <button type="button" @click="$emit('cancel')">
          {{ t("summary.cancel") }}
        </button>
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import {
  AudioLines,
  Check,
  Clock,
  CloudDownload,
  FileText,
  Sparkles,
} from "@lucide/vue";
import { useTranscriptStore } from "@/stores/transcriptStore";
import { useI18n } from "@/composables/useI18n";
import type { ChainStage } from "@/types/summary";
import type { Estimate } from "@/utils/stageTiming";
import StageTime from "./StageTime.vue";

const props = defineProps<{
  stage: ChainStage | null;
  includeSummary?: boolean;
  formatLabel?: string;
  summaryLabel?: string;
  summaryProgress?: number;
  estimate?: Estimate | null;
  keepPrevious?: boolean;
}>();
defineEmits<{ cancel: [] }>();
const store = useTranscriptStore();
const { t } = useI18n();
const phases = [
  { key: "job.extract", icon: AudioLines },
  { key: "job.speech", icon: FileText },
  { key: "job.summary", icon: Sparkles },
] as const;
const rows = computed(() =>
  props.includeSummary ? phases : phases.slice(0, 2),
);
const active = computed(() => {
  if (props.stage === "transcribing" || props.stage === "naming") return 1;
  if (!props.includeSummary || !props.stage || props.stage === "extracting")
    return 0;
  return 2;
});
const parts = computed(() => props.stage === "writing_parts");
const fraction = computed(() =>
  active.value === 2 ? (props.summaryProgress ?? -1) : store.progress,
);
const title = computed(() => {
  if (active.value === 2) return props.summaryLabel || t("job.summary");
  if (props.stage === "naming") return t("speakers.naming");
  if (active.value === 1) return t("summary.transcribing");
  if (store.cloud)
    return t("job.reading", {
      provider: store.cloud.provider || t("job.cloud"),
    });
  return t("summary.extracting");
});
const edge = computed(() =>
  !store.isRunning && store.transcript
    ? store.transcript.model === "typhoon-edge-33m"
    : store.typhoon,
);
const device = computed(() => {
  if (edge.value) return "Typhoon Edge · CPU";
  const status = store.execution;
  if (!status || (status.device === "gpu" && !status.gpu_name))
    return t("job.devicePending");
  if (status.fallback)
    return t(
      status.fallback === "no_gpu"
        ? "transcript.device.noGpu"
        : "transcript.device.gpuFailed",
    );
  if (status.device === "cpu") return "Whisper · CPU";
  return "Whisper · GPU (" + status.gpu_name + ")";
});
function percent(index: number) {
  if (index < active.value) return 100;
  if (index > active.value) return 0;
  const p = fraction.value;
  return p < 0 ? undefined : Math.floor(Math.min(1, p) * 100 + 1e-8);
}
function valueLabel(index: number) {
  if (index > active.value) return t("job.waiting");
  const value = percent(index);
  return value === undefined ? t("job.working") : value + "%";
}
</script>

<style scoped>
.job-scroll {
  @apply flex flex-1 min-h-0 flex-col overflow-y-auto px-4 py-6;
  container-type: inline-size;
}
.job {
  @apply w-full max-w-[650px] m-auto rounded-2xl border border-fg/10 bg-surface p-8 text-fg shadow-sm;
}
header,
.line,
footer,
.time,
.cloud {
  @apply flex items-center gap-3;
}
.symbol {
  @apply grid size-12 shrink-0 place-items-center rounded-xl bg-fg/5 text-fg;
}
.symbol svg {
  @apply size-7;
}
h2 {
  @apply text-[22px] font-semibold leading-snug break-words;
}
.muted,
.detail {
  @apply text-sm text-fg/70 leading-relaxed;
}
ol {
  @apply my-7 space-y-6;
}
.line {
  @apply text-fg/60;
}
.number {
  @apply grid size-7 shrink-0 place-items-center rounded-full border border-fg/15 text-xs;
}
.name {
  @apply font-medium;
}
.value {
  @apply ml-auto text-sm tabular-nums;
}
.active .line {
  @apply text-accent;
}
.active .number {
  @apply bg-accent text-white border-transparent;
}
.done .line {
  @apply text-fg/80;
}
.done .number {
  @apply text-accent bg-accent/10 border-transparent;
}
.track {
  @apply h-1.5 mt-2 overflow-hidden rounded-full bg-fg/10;
}
.track > div {
  @apply h-full rounded-full bg-accent;
}
.done .track > div {
  @apply opacity-50;
}
.detail {
  @apply mt-3 space-y-1;
}
.cloud {
  @apply items-start;
}
.time {
  @apply text-fg/75;
}
footer {
  @apply justify-between border-t border-fg/10 pt-5;
}
footer button {
  @apply shrink-0 rounded-lg border border-fg/15 px-4 py-2 text-sm hover:bg-fg/5 focus-visible:ring-2 focus-visible:ring-accent;
}
@media (prefers-reduced-motion: no-preference) {
  .moving {
    animation: slide 1.6s ease-in-out infinite alternate;
  }
}
@keyframes slide {
  to {
    transform: translateX(212%);
  }
}
@container (max-width: 470px) {
  .job {
    @apply p-4 rounded-2xl;
  }
  .symbol {
    @apply size-10;
  }
  h2 {
    @apply text-lg;
  }
  .line {
    @apply gap-2 text-sm;
  }
  footer {
    @apply flex-wrap;
  }
}
</style>
