<template>
  <section class="mb-3">
    <div ref="controls" @keydown.esc="escape">
      <div class="flex items-center gap-1 pl-2 pr-1 py-0.5">
        <button
          class="group-toggle flex items-center gap-1 min-w-0 flex-1 text-left text-xs font-semibold text-fg/60"
          :aria-expanded="!group.collapsed"
          :disabled="searching || !library.writesEnabled"
          @click="collapse"
        >
          <ChevronRight
            class="w-3.5 h-3.5 shrink-0 transition-transform"
            :class="{ 'rotate-90': !group.collapsed }"
          />
          <span class="truncate">{{
            group.name || t("library.uncategorized")
          }}</span
          ><span class="ml-auto tabular-nums text-fg/40"
            >{{ group.matching }}/{{ group.total }}</span
          >
        </button>
        <button
          ref="trigger"
          data-testid="project-actions"
          class="rounded-lg p-2 text-fg/60 hover:bg-fg/10 hover:text-fg aria-expanded:bg-accent/15 aria-expanded:text-accent focus-visible:ring-2 focus-visible:ring-accent"
          :aria-label="`${t('library.actions')}: ${group.name || t('library.uncategorized')}`"
          :aria-expanded="menu"
          :disabled="!library.writesEnabled"
          @click="menu ? dismiss() : show('actions')"
        >
          <Ellipsis class="w-4 h-4" />
        </button>
      </div>
      <div
        v-if="menu"
        ref="panel"
        class="library-actions"
        role="group"
        :aria-label="t('library.actions')"
      >
        <template v-if="page === 'actions'">
          <button data-testid="project-add" @click="add">
            <FilePlus2 />{{ t("library.addHere") }}
          </button>
          <template v-if="group.id !== 'uncategorized'">
            <button
              ref="renameButton"
              data-testid="project-rename"
              @click="show('rename')"
            >
              <PencilLine />{{ t("library.renameProject") }}
            </button>
            <div class="divider" />
            <button
              ref="deleteButton"
              class="remove"
              data-testid="project-delete"
              @click="show('confirm')"
            >
              <Trash2 />{{ t("library.deleteProject") }}
            </button>
          </template>
        </template>
        <LibraryNameEditor
          v-else-if="page === 'rename'"
          mode="rename"
          :initial="group.name"
          :label="t('library.renameProject')"
          :save="rename"
          @saved="closeMenu"
          @cancel="back"
        />
        <div v-else class="p-2">
          <p class="font-semibold break-words">
            {{ t("library.deleteProject") }} “{{ group.name }}”?
          </p>
          <p class="mt-1 text-xs leading-relaxed text-fg/75">
            {{ t("library.deleteHint") }}
          </p>
          <div class="mt-3 flex flex-wrap gap-2">
            <button
              ref="cancelButton"
              class="cancel"
              data-testid="project-cancel"
              :disabled="busy"
              @click="back"
            >
              {{ t("library.cancel") }}
            </button>
            <button
              class="confirm"
              data-testid="project-confirm"
              :disabled="busy"
              @click="remove"
            >
              {{ t("library.deleteProject") }}
            </button>
          </div>
        </div>
      </div>
    </div>
    <div v-if="!group.collapsed" class="space-y-0.5">
      <LibraryRow v-for="item in group.items" :key="item.id" :item="item" :reader="reader" />
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import {
  ChevronRight,
  Ellipsis,
  FilePlus2,
  PencilLine,
  Trash2,
} from "@lucide/vue";
import { useLibraryStore } from "@/stores/libraryStore";
import { useKeyboardShortcuts } from "@/composables/useKeyboardShortcuts";
import { useI18n } from "@/composables/useI18n";
import type { visibleLibrary } from "@/utils/libraryView";
import LibraryRow from "./LibraryRow.vue";
import LibraryNameEditor from "./LibraryNameEditor.vue";
const props = defineProps<{
  group: ReturnType<typeof visibleLibrary>["groups"][number];
  searching?: boolean;
  reader?: boolean;
}>();
const library = useLibraryStore(),
  { t } = useI18n(),
  { openFileDialog } = useKeyboardShortcuts();
type Page = "actions" | "rename" | "confirm";
const page = ref<Page | null>(null);
const menu = computed(() => page.value !== null);
const busy = ref(false);
const controls = ref<HTMLElement>(),
  panel = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>(),
  renameButton = ref<HTMLButtonElement>(),
  deleteButton = ref<HTMLButtonElement>(),
  cancelButton = ref<HTMLButtonElement>();

watch(
  menu,
  (open, _, cleanup) => {
    if (!open || typeof document === "undefined") return;
    const outside = (event: Event) => {
      if (
        page.value !== "rename" &&
        !event.composedPath().includes(controls.value!)
      )
        dismiss();
    };
    document.addEventListener("pointerdown", outside, true);
    cleanup(() => document.removeEventListener("pointerdown", outside, true));
  },
  { flush: "sync" },
);

async function show(next: Page) {
  page.value = next;
  await nextTick();
  if (next === "confirm") cancelButton.value?.focus();
  panel.value?.scrollIntoView?.({ block: "nearest" });
}
function dismiss() {
  if (!busy.value) page.value = null;
}
async function closeMenu() {
  dismiss();
  await nextTick();
  trigger.value?.focus();
}
async function back() {
  if (busy.value) return;
  if (page.value === "actions") return closeMenu();
  const target = page.value === "rename" ? renameButton : deleteButton;
  await show("actions");
  target.value?.focus();
}
function escape(event: KeyboardEvent) {
  if (!menu.value) return;
  event.stopPropagation();
  event.preventDefault();
  void back();
}
function add() {
  dismiss();
  trigger.value?.focus();
  void openFileDialog(
    props.group.id === "uncategorized" ? null : props.group.id,
  );
}
function collapse() {
  if (!props.searching) void library.toggleGroup(props.group.id);
}
function rename(name: string) {
  return library.apply({ type: "rename_project", id: props.group.id, name });
}
async function remove() {
  if (busy.value) return;
  busy.value = true;
  try {
    if (await library.apply({ type: "delete_project", id: props.group.id }))
      page.value = null;
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped src="./libraryActions.css"></style>
