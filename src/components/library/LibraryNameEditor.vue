<template>
  <form
    data-testid="name-form"
    class="space-y-3 text-sm text-fg"
    :class="
      embedded
        ? 'p-2'
        : 'rounded-xl border border-fg/10 bg-surface p-3.5 shadow-sm'
    "
    @submit.prevent="submit"
    @keydown.esc.stop.prevent="cancel"
  >
    <label :for="fieldId" class="flex items-center gap-2.5 font-semibold">
      <FolderPlus
        v-if="mode === 'create' || mode === 'move'"
        class="size-[18px] shrink-0 text-accent"
      />
      <PencilLine v-else class="size-[18px] shrink-0 text-accent" />
      {{ label }}
    </label>
    <input
      :id="fieldId"
      ref="input"
      v-model="draft"
      data-testid="name-input"
      class="block min-h-10 w-full min-w-0 rounded-lg border bg-chrome px-3 py-2 text-sm text-fg placeholder:text-fg/50 focus:outline-none focus:ring-2"
      :class="
        invalid
          ? 'border-danger focus:ring-danger/20'
          : 'border-fg/20 focus:border-accent focus:ring-accent/20'
      "
      :placeholder="mode ? t('library.projectName') : undefined"
      :aria-invalid="invalid"
      :aria-describedby="invalid ? fieldId + '-error' : undefined"
      :disabled="busy"
      @input="touched = true"
    />
    <p
      v-if="invalid"
      :id="fieldId + '-error'"
      role="alert"
      class="text-xs text-danger"
    >
      {{ t("library.nameInvalid") }}
    </p>
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        data-testid="name-cancel"
        class="flex-1 border border-fg/15 hover:bg-fg/5"
        :disabled="busy"
        @click="cancel"
      >
        {{ t("library.cancel") }}
      </button>
      <button
        type="submit"
        data-testid="name-save"
        class="flex-[1.25] bg-blue-600 text-white enabled:hover:bg-blue-700"
        :disabled="busy || (!!mode && !valid)"
      >
        {{ busy ? t("library.saving") : t(action) }}
      </button>
    </div>
  </form>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId } from "vue";
import { FolderPlus, PencilLine } from "@lucide/vue";
import { useI18n } from "@/composables/useI18n";
const props = defineProps<{
  mode?: "create" | "rename" | "move";
  initial: string;
  label: string;
  save: (name: string) => Promise<boolean>;
}>();
const emit = defineEmits<{ cancel: []; saved: [] }>();
const { t } = useI18n();
const fieldId = useId();
const embedded = computed(
  () => props.mode === "rename" || props.mode === "move",
);
const action = computed(() =>
  props.mode === "create"
    ? "library.create"
    : props.mode === "move"
      ? "library.createMoveAction"
      : "library.save",
);
const draft = ref(props.initial),
  busy = ref(false),
  touched = ref(false);
const length = computed(() => Array.from(draft.value.trim()).length);
const valid = computed(() => length.value > 0 && length.value <= 120);
const invalid = computed(
  () => length.value > 120 || (touched.value && !valid.value),
);
const input = ref<HTMLInputElement>();
const returnTarget =
  typeof document === "undefined"
    ? null
    : (document.activeElement as HTMLElement | null);
onMounted(() => {
  input.value?.focus();
  if (props.mode === "rename") input.value?.select?.();
  input.value?.form?.scrollIntoView?.({ block: "nearest" });
});
onUnmounted(() => {
  if (returnTarget?.isConnected) returnTarget.focus();
});
function cancel() {
  if (!busy.value) emit("cancel");
}
async function submit() {
  touched.value = true;
  if (!valid.value || busy.value) return;
  busy.value = true;
  try {
    if (await props.save(draft.value.trim())) emit("saved");
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped>
button {
  @apply min-h-10 rounded-lg px-2 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50;
}
</style>
