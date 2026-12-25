<template>
  <span v-if="!citationsOnly" class="block whitespace-pre-wrap break-words">
    <template v-for="(part, index) in prose" :key="index">
      <strong v-if="part.type === 'bold'" class="font-semibold text-fg/95"><SpeakerText :text="part.text" /></strong>
      <SpeakerText v-else :text="part.text" />
    </template>
  </span>
  <span v-if="showTimestamps && citations.length" class="flex flex-wrap gap-1.5 mt-2 select-none">
    <button
      v-for="part in visibleCitations"
      :key="part.seconds"
      class="inline-flex items-center gap-1 rounded-md border border-accent/15 bg-accent/[0.07] px-2 py-0.5 font-mono text-[11px] leading-5 text-accent hover:bg-accent/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent transition-colors"
      :title="t('summary.jump', { time: part.label })"
      :aria-label="t('summary.jump', { time: part.label })"
      @click="emit('seek', part.seconds)"
    >
      <Play class="w-2.5 h-2.5" aria-hidden="true" />
      <span v-if="!citationsOnly && speakerByTime?.get(part.seconds)" class="font-sans">{{ speakerByTime.get(part.seconds) }} · </span>
      {{ part.label }}
    </button>
    <button
      v-if="extraCount > 0"
      class="rounded-md px-2 py-0.5 text-xs text-accent hover:bg-accent/15 focus-visible:outline focus-visible:outline-accent"
      :aria-expanded="expanded"
      :aria-label="
        expanded ? t('summary.fewerTimes') : t('summary.moreTimes', { count: extraCount })
      "
      @click="expanded = !expanded"
    >
      {{ expanded ? t('summary.fewerTimes') : `+${extraCount}` }}
    </button>
  </span>
</template>

<script setup lang="ts">
import SpeakerText from './SpeakerText.vue';
import type { InlinePart } from '@/utils/summaryMarkdown';
import { computed, ref, inject, type ComputedRef } from 'vue';
import { Play } from '@lucide/vue';
import { useI18n } from '@/composables/useI18n';

const props = withDefaults(defineProps<{ parts: InlinePart[]; showTimestamps?: boolean; citationsOnly?: boolean }>(), {
  showTimestamps: false,
});
const prose = computed(() => {
  // Moving citations to the end can bring two spaces together.
  const words = props.parts.filter((part) => part.type !== 'stamp');
  return words.map((part, i) =>
    words[i - 1]?.text.endsWith(' ') && part.text.startsWith(' ')
      ? { ...part, text: part.text.trimStart() }
      : part,
  );
});
const speakerByTime = inject<ComputedRef<Map<number, string>>>('speakerByTime');
const expanded = ref(false);
const previewCount = 1;
const citations = computed(() => {
  const stamps = props.parts.filter((part) => part.type === 'stamp');
  return [...new Map(stamps.map((stamp) => [stamp.seconds, stamp])).values()];
});
const extraCount = computed(() => citations.value.length - previewCount);
const visibleCitations = computed(() =>
  expanded.value ? citations.value : citations.value.slice(0, previewCount),
);
const emit = defineEmits<{ (e: 'seek', seconds: number): void }>();

const { t } = useI18n();
</script>
