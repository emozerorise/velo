<template>
  <div
    ref="panel"
    class="library-actions"
    role="group"
    :aria-label="t('library.actions')"
    @keydown.esc.stop.prevent="back"
  >
    <template v-if="page === 'actions'">
      <button data-testid="recording-rename" @click="emit('rename')">
        <PencilLine />{{ t("library.rename") }}
      </button>
      <button
        v-if="item.display_name"
        @click="apply({ type: 'reset_name', id: item.id })"
      >
        <RotateCcw />{{ t("library.reset") }}
      </button>
      <button
        @click="apply({ type: 'set_pin', id: item.id, pinned: !item.pinned })"
      >
        <PinOff v-if="item.pinned" /><Pin v-else />
        {{ t(item.pinned ? "library.unpin" : "library.pin") }}
      </button>
      <button
        ref="moveButton"
        data-testid="recording-move"
        @click="show('projects')"
      >
        <FolderInput />
        <span class="min-w-0">
          {{ t("library.move") }}
          <span
            class="block truncate text-xs text-fg/60"
            :title="currentProject"
            >{{ currentProject }}</span
          >
        </span>
        <ChevronRight class="ml-auto" />
      </button>
      <div class="divider" />
      <button
        ref="removeButton"
        class="remove"
        data-testid="recording-remove"
        @click="show('confirm')"
      >
        <CircleMinus />{{ t("library.remove") }}
      </button>
    </template>
    <template v-else-if="page === 'projects'">
      <button
        ref="backButton"
        :disabled="busy"
        class="font-medium"
        :aria-label="t('library.back')"
        @click="back"
      >
        <ChevronLeft />{{ t("library.move") }}
      </button>
      <div class="divider" />
      <div class="max-h-52 overflow-y-auto overscroll-contain">
        <button
          v-for="project in destinations"
          :key="project.id ?? ''"
          :data-testid="'destination-' + (project.id ?? 'none')"
          :aria-pressed="item.project_id === project.id"
          :title="project.name"
          :disabled="busy"
          @click="move(project.id)"
        >
          <Folder v-if="project.id" /><Inbox v-else />
          <span class="min-w-0 break-words">{{ project.name }}</span>
          <Check v-if="item.project_id === project.id" class="ml-auto" />
        </button>
      </div>
      <div class="divider" />
      <button
        v-if="!creating"
        ref="createButton"
        class="new-project"
        :disabled="busy"
        @click="creating = true"
      >
        <FolderPlus />{{ t("library.createAndMove") }}
      </button>
      <LibraryNameEditor
        v-else
        mode="move"
        initial=""
        :label="t('library.createAndMove')"
        :save="createAndMove"
        @cancel="finishCreate"
        @saved="finishCreate"
      />
    </template>
    <div v-else class="p-2">
      <p class="font-semibold">{{ t("library.remove") }}</p>
      <p class="mt-1 text-xs leading-relaxed text-fg/75">
        {{ t("library.removeHint") }}
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <button
          ref="cancelButton"
          class="cancel"
          data-testid="remove-cancel"
          :disabled="busy"
          @click="back"
        >
          {{ t("library.cancel") }}
        </button>
        <button
          class="confirm"
          data-testid="remove-confirm"
          :disabled="busy"
          @click="apply({ type: 'remove_recording', id: item.id })"
        >
          {{ t("library.confirmRemove") }}
        </button>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleMinus,
  Folder,
  FolderInput,
  FolderPlus,
  Inbox,
  PencilLine,
  Pin,
  PinOff,
  RotateCcw,
} from "@lucide/vue";
import type { LibraryRecording, LibraryMutation } from "@/types/library";
import { useLibraryStore } from "@/stores/libraryStore";
import { useI18n } from "@/composables/useI18n";
import LibraryNameEditor from "./LibraryNameEditor.vue";

const props = defineProps<{ item: LibraryRecording }>();
const emit = defineEmits<{ rename: []; done: [] }>();
const library = useLibraryStore();
const { t } = useI18n();
const page = ref<"actions" | "projects" | "confirm">("actions");
const creating = ref(false);
const busy = ref(false);
const panel = ref<HTMLElement>();
const moveButton = ref<HTMLButtonElement>();
const removeButton = ref<HTMLButtonElement>();
const backButton = ref<HTMLButtonElement>();
const cancelButton = ref<HTMLButtonElement>();
const createButton = ref<HTMLButtonElement>();
const destinations = computed(() => [
  { id: null, name: t("library.uncategorized") },
  ...library.snapshot.projects,
]);
const currentProject = computed(
  () =>
    destinations.value.find((p) => p.id === props.item.project_id)?.name ??
    t("library.uncategorized"),
);

function reveal() {
  panel.value?.scrollIntoView?.({ block: "nearest" });
}
onMounted(reveal);

async function show(next: "projects" | "confirm") {
  page.value = next;
  await nextTick();
  (next === "projects" ? backButton : cancelButton).value?.focus();
  reveal();
}

async function back() {
  if (busy.value) return;
  if (creating.value) return finishCreate();
  if (page.value === "actions") return emit("done");
  const target = page.value === "projects" ? moveButton : removeButton;
  page.value = "actions";
  await nextTick();
  target.value?.focus();
}

async function apply(mutation: LibraryMutation) {
  if (busy.value) return;
  busy.value = true;
  try {
    if (await library.apply(mutation)) emit("done");
  } finally {
    busy.value = false;
  }
}

function move(id: string | null) {
  if (id === props.item.project_id) return back();
  return apply({ type: "move_recording", id: props.item.id, project_id: id });
}

async function finishCreate() {
  if (busy.value) return;
  creating.value = false;
  await nextTick();
  createButton.value?.focus();
}

async function createAndMove(name: string) {
  if (busy.value) return false;
  busy.value = true;
  try {
    const id = crypto.randomUUID();
    if (!(await library.apply({ type: "create_project", id, name })))
      return false;
    // Keep the new destination available for retry if moving fails.
    if (
      await library.apply({
        type: "move_recording",
        id: props.item.id,
        project_id: id,
      })
    )
      emit("done");
    return true;
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped src="./libraryActions.css"></style>
