<template>
  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg/75">
    <span class="flex items-center gap-2">
      <Users class="size-4 shrink-0" aria-hidden="true" />
      {{ t('speakers.roster') }}
    </span>
    <span data-testid="speaker-names" class="flex flex-wrap items-center gap-1.5 min-w-0 [overflow-wrap:anywhere]">
      <button
        v-if="filterable && names.length" type="button" data-testid="all-speakers"
        class="rounded-full px-2.5 py-0.5 hover:bg-fg/10 aria-pressed:bg-fg/10 aria-pressed:text-fg"
        :aria-pressed="!selected" @click="$emit('filter', null)">{{ t('speakers.all') }}</button>
      <component
        :is="filterable ? 'button' : 'span'"
        v-for="(speaker, index) in names" :key="index" :data-speaker-tone="speaker.tone"
        :type="filterable ? 'button' : undefined"
        :aria-pressed="filterable ? selected === speaker.name : undefined"
        :title="filterable ? t('speakers.filterMentions', { name: speaker.name }) : undefined"
        :data-testid="`speaker-filter-${index}`"
        class="speaker-chip inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold"
        @click="filterable && $emit('filter', selected === speaker.name ? null : speaker.name)">
        <span aria-hidden="true" class="size-1.5 shrink-0 rounded-full bg-current" />
        <bdi :data-testid="`speaker-name-${index}`">{{ speaker.name }}</bdi>
      </component>
      <template v-if="!names.length">{{ t('speakers.unnamed') }}</template>
    </span>
    <button
      type="button" data-testid="edit-speakers" :disabled="disabled"
      class="inline-flex items-center gap-1 rounded-lg bg-accent/10 px-2 py-1 text-[13px] font-medium text-accent hover:bg-accent/20 disabled:opacity-50"
      @click="$emit('edit')">
      <Pencil class="size-3.5" aria-hidden="true" />
      {{ t(names.length ? 'speakers.editNames' : 'speakers.addNames') }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { Pencil, Users } from '@lucide/vue';
import { useI18n } from '@/composables/useI18n';

defineProps<{ names: { name: string; tone: number }[]; disabled: boolean; filterable?: boolean; selected?: string | null }>();
defineEmits<{ edit: []; filter: [name: string | null] }>();
const { t } = useI18n();
</script>

<style scoped>
.speaker-chip {
  background: color-mix(in srgb, currentColor 12%, transparent);
}
button.speaker-chip:hover, .speaker-chip[aria-pressed=true] {
  background: color-mix(in srgb, currentColor 20%, transparent);
}
.speaker-chip[aria-pressed=true] { box-shadow: inset 0 0 0 1px currentColor; }
</style>
