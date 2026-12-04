<template>
  <span>{{ label }}</span>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "@/composables/useI18n";
import { remainingSeconds, type Estimate } from "@/utils/stageTiming";

const props = defineProps<{ estimate?: Estimate | null; progress: number }>();
const { t } = useI18n();
const now = ref(performance.now());
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(() => {
    now.value = performance.now();
  }, 5000);
});
onUnmounted(() => clearInterval(timer));
const label = computed(() => {
  if (props.progress >= 1) return t("job.finishing");
  if (props.progress < 0) return t("job.unknown");
  const seconds = remainingSeconds(props.estimate ?? null, now.value);
  if (seconds === null) return t("job.estimating");
  return seconds < 60
    ? t("job.soon")
    : t("job.eta", { minutes: Math.ceil(seconds / 60) });
});
</script>
