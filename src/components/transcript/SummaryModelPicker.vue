<template>
  <button
    type="button" data-testid="change-model" aria-haspopup="dialog"
    :aria-expanded="open" :disabled="disabled" class="flex w-full items-center gap-3 rounded-xl border border-fg/15 px-4 py-3 text-left hover:bg-fg/5"
    @click="show">
    <Cpu class="size-5 shrink-0 text-accent" aria-hidden="true" />
    <span class="truncate font-medium" :title="selected">{{ selected || t('summary.pickModel') }}</span>
    <span v-if="selected && selected === previous" class="badge">{{ t('summary.previousModel') }}</span>
    <span class="ml-auto shrink-0 text-sm text-accent">{{ t('summary.changeModel') }}</span>
    <ChevronDown class="size-4 shrink-0 text-accent" aria-hidden="true" />
  </button>
  <BaseModal :is-open="open" :title="t('summary.pickModel')" @close="open = false">
    <label class="mb-3 flex items-center gap-2 rounded-xl border border-fg/15 bg-fg/[.03] px-3 focus-within:border-accent/70">
      <Search class="size-4 shrink-0 text-fg/60" aria-hidden="true" />
      <input
        v-model="query" autofocus type="search" autocorrect="off" autocapitalize="none" spellcheck="false" data-testid="model-search"
        :placeholder="t('summary.searchModel')" :aria-label="t('summary.searchModel')"
        class="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none"
        @keydown.enter.prevent="selectOnly" />
      <span class="text-xs tabular-nums text-fg/60" role="status">{{ matches.length }} / {{ models.length }}</span>
    </label>
    <div :key="query" class="h-[min(48vh,400px)] overflow-y-auto overscroll-contain pr-1">
      <p v-if="!matches.length" class="py-10 text-center text-sm text-fg/65">{{ t('summary.noModelMatch') }}</p>
      <template v-for="(names, group) in groups" :key="group">
        <section v-if="names.length" class="mb-3">
          <h4 class="flex items-center gap-2 px-2 py-2 text-xs font-medium text-fg/65">
            <component :is="icons[group]" class="size-3.5" aria-hidden="true" />
            {{ t(labels[group]) }}
          </h4>
          <button
            v-for="name in names" :key="name" type="button" :data-testid="'model-' + name"
            :aria-pressed="name === selected" class="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[15px] hover:bg-fg/5 focus-visible:outline-accent aria-pressed:bg-accent/10 aria-pressed:text-accent"
            @click="select(name)">
            <span class="mr-auto break-all">{{ name }}</span>
            <span v-if="name === previous" class="badge">{{ t('summary.previousModel') }}</span>
            <Check v-if="name === selected" class="size-5 shrink-0" aria-hidden="true" />
          </button>
        </section>
      </template>
    </div>
  </BaseModal>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check, ChevronDown, Clock, Cpu, Layers, Search, Star } from '@lucide/vue';
import BaseModal from '@/components/common/BaseModal.vue';
import { useI18n } from '@/composables/useI18n';
import { modelGroups, modelHistory } from '@/utils/summaryModelHistory';

const props = defineProps<{
  models: string[];
  selected: string;
  previous?: string;
  initiallyOpen?: boolean;
  provider: { provider: string; base_url: string };
  disabled: boolean;
}>();
const emit = defineEmits<{ select: [model: string] }>();
const { t } = useI18n();
const open = ref(false);
const query = ref('');
const history = ref<string[]>([]);
const groups = computed(() => modelGroups(props.models, history.value, query.value));
const matches = computed(() => Object.values(groups.value).flat());
const icons = { frequent: Star, recent: Clock, other: Layers };
const labels = computed(() => ({
  frequent: 'summary.frequentModels',
  recent: 'summary.recentModels',
  other: groups.value.frequent.length || groups.value.recent.length ? 'summary.otherModels' : 'summary.allModels',
} as const));

function show() {
  history.value = modelHistory(props.provider);
  query.value = '';
  open.value = true;
}
if (props.initiallyOpen) show();
function select(name: string) {
  open.value = false;
  emit('select', name);
}
function selectOnly(event: KeyboardEvent) {
  if (!event.isComposing && matches.value.length === 1) select(matches.value[0]);
}
</script>

<style scoped>
.badge { @apply shrink-0 rounded-md bg-fg/[.06] px-2 py-0.5 text-xs text-fg/75; }
</style>
