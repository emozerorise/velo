<template>
  <dialog
    ref="dialog"
    aria-labelledby="pdf-title"
    class="bg-surface text-fg rounded-2xl shadow-2xl"
    @keydown.stop
    @cancel.prevent="close"
  >
    <header class="flex items-center gap-3 px-5 py-3 border-b border-fg/10">
      <FileText class="size-5 text-accent" />
      <div class="flex-1 min-w-0">
        <h2 id="pdf-title" class="font-semibold">{{ t('reader.preview') }}</h2>
        <p class="truncate text-xs text-fg/60">{{ pdfName(title) }}</p>
      </div>
      <button class="p-2" :aria-label="t('reader.zoom')" :aria-pressed="zoom" @click="zoom = !zoom">
        <component :is="zoom ? Minimize2 : ZoomIn" class="size-4" />
      </button>
      <button class="p-2" :disabled="busy" :aria-label="t('common.close')" @click="close">
        <X class="size-5" />
      </button>
    </header>
    <div class="bg-fg/5 overflow-auto p-4">
      <article class="mx-auto bg-white shadow select-text" :class="{ zoom }">
        <div class="flex gap-2 items-center pb-3 border-b">
          <img :src="logo" alt="" width="24" /><b>Velo</b
          ><strong class="ml-auto text-blue-700">{{ t('workspace.summaryTitle') }}</strong>
        </div>
        <h2 class="text-xl font-semibold mt-4">{{ title }}</h2>
        <p class="text-slate-500">{{ [date, duration].filter(Boolean).join(' / ') }}</p>
        <p v-if="speakers" class="text-slate-600">{{ speakers }}</p>
        <p v-if="warning" class="text-amber-800">{{ warning }}</p>
        <section v-for="(section, i) in sections" :key="i">
          <h3 v-if="section.title" :class="{ 'text-blue-700': section.kind === 'decisions' }">
            {{ section.title }}
          </h3>
          <template v-for="(node, j) in section.nodes" :key="j">
            <h4 v-if="node.type === 'subheading'" class="font-semibold">{{ node.text }}</h4>
            <table v-else-if="node.type === 'table'" class="w-full table-fixed text-left">
              <thead class="bg-slate-100">
                <tr>
                  <th v-for="(h, k) in node.headers" :key="k">{{ h }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, k) in node.rows" :key="k">
                  <td v-for="(cell, n) in row" :key="n">{{ plain(cell) }}</td>
                </tr>
              </tbody>
            </table>
            <p v-else>{{ plain(node.parts) }}</p>
          </template>
        </section>
        <h3 v-if="moments.length">{{ t('reader.timeline') }}</h3>
        <p v-for="m in moments" :key="m.start" class="flex gap-3">
          <b class="text-blue-700 tabular-nums">{{ formatTime(m.start) }}</b
          >{{ m.title }}
        </p>
      </article>
    </div>
    <footer class="flex items-center gap-3 px-5 py-3 text-sm">
      <span class="mr-auto text-fg/65" role="status">{{ status ? t(status) : 'A4' }}</span>
      <button :disabled="busy" @click="close">{{ t('common.close') }}</button>
      <button
        class="rounded-full bg-fg text-surface py-2 px-4 whitespace-nowrap"
        :disabled="busy"
        @click="download"
      >
        {{ t(busy ? 'reader.saving' : 'reader.save') }}
      </button>
    </footer>
  </dialog>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { FileText, Minimize2, ZoomIn, X } from '@lucide/vue';
import { useI18n } from '@/composables/useI18n';
import { useVideoMask } from '@/composables/useVideoMask';
import { saveMeetingPdf, type MeetingDocument } from '@/services/meetingPdf';
import { pdfName } from '@/utils/meetingReader';
import { formatTime } from '@/utils/formatters';
import type { InlinePart } from '@/utils/summaryMarkdown';
import logo from '../../../src-tauri/icons/64x64.png';
const props = defineProps<MeetingDocument>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const dialog = ref<HTMLDialogElement>();
const zoom = ref(false),
  busy = ref(false);
const status = ref<'reader.saved' | 'reader.invalid' | 'reader.failed'>();
useVideoMask(() => true);
onMounted(() => dialog.value?.showModal());
function close() {
  if (!busy.value) emit('close');
}
function plain(parts: InlinePart[]) {
  return parts.map((p) => (p.type === 'stamp' ? ' [' + p.label + ']' : p.text)).join('');
}
async function download() {
  if (busy.value) return;
  busy.value = true;
  status.value = undefined;
  try {
    const result = await saveMeetingPdf({ ...props });
    if (result === 'saved') status.value = 'reader.saved';
    if (result === 'invalid') status.value = 'reader.invalid';
  } catch {
    status.value = 'reader.failed';
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped>
dialog[open] {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  width: min(710px, 95vw);
  height: 92vh;
  margin: auto;
  pointer-events: auto;
  padding: 0;
}
dialog::backdrop {
  background: #050b1666;
}
article {
  width: min(510px, 100%);
  min-height: 680px;
  padding: 34px;
  line-height: 1.65;
  font-size: 12px;
  color: #233451;
  overflow-wrap: anywhere;
}
article.zoom {
  width: 800px;
  font-size: 17px;
  padding: 48px;
}
h3 {
  font-weight: 600;
  font-size: 1.25em;
  margin: 13px 0 5px;
}
article p {
  margin: 5px 0;
}
th,
td {
  padding: 5px;
  border-bottom: 1px solid #dae2ee;
}
</style>
