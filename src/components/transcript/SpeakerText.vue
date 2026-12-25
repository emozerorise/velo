<template>
  <template v-for="(piece, index) in pieces" :key="index">
    <span
v-if="piece.tone !== undefined" :data-speaker-tone="piece.tone"
      class="speaker-mention">{{ piece.text }}</span>
    <template v-else>{{ piece.text }}</template>
  </template>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import { speakerHighlights } from '@/utils/speakerHighlights';

const props = defineProps<{ text: string }>();
const match = inject(speakerHighlights, null);
const pieces = computed(() => match?.value(props.text) ?? [{ text: props.text, tone: undefined }]);
</script>

<style scoped>
.speaker-mention {
  font-weight: 600;
  background: color-mix(in srgb, currentColor 9%, transparent);
  border-radius: 0.35em;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
}
</style>
