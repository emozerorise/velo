<template>
  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg/75">
    <span class="flex items-center gap-2">
      <Users class="size-4 shrink-0" aria-hidden="true" />
      {{ t('speakers.roster') }}
    </span>
    <span data-testid="speaker-names" class="min-w-0 text-fg [overflow-wrap:anywhere]">
      {{ names.length ? names.join(', ') : t('speakers.unnamed') }}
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

defineProps<{ names: string[]; disabled: boolean }>();
defineEmits<{ edit: [] }>();
const { t } = useI18n();
</script>
