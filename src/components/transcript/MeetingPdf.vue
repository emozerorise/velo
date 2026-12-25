<template>
  <dialog
ref="dialog" aria-labelledby="pdf-title" class="bg-surface text-fg rounded-2xl shadow-2xl"
    @keydown.stop @cancel.prevent="close">
    <header class="flex items-center gap-3 px-5 py-3 border-b border-fg/10 min-w-0">
      <span class="grid place-items-center size-10 shrink-0 rounded-xl bg-accent/10 text-accent">
        <FileText class="size-5" />
      </span>
      <div class="min-w-0 flex-1">
        <h2 id="pdf-title" class="font-semibold">{{ t('reader.preview') }}</h2>
        <p class="truncate text-xs text-fg/60" :title="pdfName(title)">{{ pdfName(title) }}</p>
      </div>
      <button :disabled="busy" :aria-label="t('common.close')" @click="close"><X /></button>
    </header>
    <div class="body">
      <div class="viewer">
        <div class="toolbar">
          <div class="tools">
            <button :disabled="page <= 1" :aria-label="t('reader.pdfPrev')" @click="page--"><ChevronLeft /></button>
            <span class="px-1 tabular-nums" aria-live="polite">{{ page }} / {{ pages || '–' }}</span>
            <button :disabled="page >= pages" :aria-label="t('reader.pdfNext')" @click="page++"><ChevronRight /></button>
          </div>
          <div class="tools">
            <button :disabled="scale <= 0.5" :aria-label="t('reader.pdfSmaller')" @click="zoom(-1)"><Minus /></button>
            <span class="w-12 text-center tabular-nums">{{ Math.round(scale * 100) }}%</span>
            <button :disabled="scale >= 2" :aria-label="t('reader.pdfLarger')" @click="zoom(1)"><Plus /></button>
            <span class="h-4 w-px bg-fg/15 mx-1" />
            <button
v-for="mode in modes" :key="mode.key" :aria-label="t(mode.label)" :title="t(mode.label)"
              :aria-pressed="fit === mode.key" @click="fit = mode.key"><component :is="mode.icon" /></button>
          </div>
        </div>
        <div
ref="viewport" class="viewport" tabindex="0" :aria-busy="!ready && !failed"
          @keydown.left.prevent="page > 1 && page--" @keydown.right.prevent="page < pages && page++">
          <div v-if="failed" class="m-auto text-center" role="alert">
            <p>{{ t('reader.pdfUnavailable') }}</p>
            <button class="text-accent mt-2" @click="retry++">{{ t('meeting.retry') }}</button>
          </div>
          <div v-else-if="!ready" class="m-auto flex items-center gap-2 text-fg/65" role="status">
            <LoaderCircle class="size-4 animate-spin" />{{ t('reader.pdfLoading') }}
          </div>
          <canvas
v-show="ready" ref="canvas" class="shadow-lg" :style="{width: 794 * scale + 'px'}"
            role="img" :aria-label="t('reader.page', {page, pages})" />
        </div>
      </div>
      <aside>
        <h3 class="font-semibold flex items-center justify-between">{{ t('reader.pdfOptions') }}
          <span class="text-xs font-medium text-fg/60 border border-fg/15 rounded-md px-2 py-0.5">A4</span>
        </h3>
        <div class="choices">
          <button
v-for="option in options" :key="option.key" role="switch"
            :aria-label="t(option.label)" :aria-checked="option.checked" :disabled="busy || settings.summaryOptionsSaving"
            @click="toggle(option.key)">
            <component :is="option.icon" class="text-fg/60" />
            <span class="flex-1">{{ t(option.caption) }}<small>{{ t(option.hint) }}</small></span>
            <span class="track"><span /></span>
          </button>
        </div>
        <p class="notice" role="status">{{ status ? t(status) : t('reader.pdfRemember') }}</p>
        <button class="save" :disabled="busy || !ready || settings.summaryOptionsSaving" @click="download">
          <Download />{{ t(busy ? 'reader.saving' : 'reader.save') }}
        </button>
      </aside>
    </div>
  </dialog>
</template>
<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import { FileText, Maximize, MoveHorizontal, Minus, Plus, X, Download, Users, Clock, ListTree,
  LoaderCircle, ChevronLeft, ChevronRight } from '@lucide/vue';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useI18n } from '@/composables/useI18n';
import { useSettingsStore } from '@/stores/settingsStore';
import { useVideoMask } from '@/composables/useVideoMask';
import { renderMeetingPdf, saveMeetingPdf, type MeetingDocument } from '@/services/meetingPdf';
import { openPdfPreview } from '@/services/pdfPreview';
import { pdfName } from '@/utils/meetingReader';
const props = defineProps<MeetingDocument>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const dialog = ref<HTMLDialogElement>();
const busy = ref(false);
const viewport = ref<HTMLDivElement>();
const canvas = ref<HTMLCanvasElement>();
const page = ref(1);
const failed = ref(false);
const ready = ref(false);
const retry = ref(0);
const file = shallowRef<{ pdf: PDFDocumentProxy; bytes: Uint8Array }>();
const pages = computed(() => file.value?.pdf.numPages ?? 0);
const modes = [
  { key: 'page', icon: Maximize, label: 'reader.pdfFit' },
  { key: 'width', icon: MoveHorizontal, label: 'reader.pdfWidth' },
] as const;
const fit = ref<'page' | 'width' | null>('width');
const manual = ref(1);
const width = ref(600);
const height = ref(600);
const scale = computed(() => fit.value === 'width' ? width.value / 794 :
  fit.value === 'page' ? Math.min(width.value / 794, height.value / 1123) : manual.value);
function zoom(direction: number) {
  manual.value = Math.max(0.5, Math.min(2, Math.round(scale.value * 10 + direction) / 10));
  fit.value = null;
}
watch(viewport, (el, _, cleanup) => {
  if (!el || typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(([entry]) => {
    width.value = entry.contentRect.width;
    height.value = entry.contentRect.height;
  });
  observer.observe(el);
  cleanup(() => observer.disconnect());
});
const settings = useSettingsStore();
const options = computed(() => {
  const general = settings.settings.general;
  return [
    { key: 'hide_pdf_speakers', icon: Users, caption: 'reader.pdfNameLabel', hint: 'reader.pdfNameHint', label: 'reader.pdfNames', checked: !general.hide_pdf_speakers },
    { key: 'show_pdf_timestamps', icon: Clock, caption: 'reader.pdfTimeLabel', hint: 'reader.pdfTimeHint', label: 'reader.pdfTimes', checked: !!general.show_pdf_timestamps },
    { key: 'hide_pdf_timeline', icon: ListTree, caption: 'reader.pdfTimelineLabel', hint: 'reader.pdfTimelineHint', label: 'reader.pdfTimeline', checked: !general.hide_pdf_timeline },
  ] as const;
});
async function toggle(key: (typeof options.value)[number]['key']) {
  status.value = undefined;
  const value = !settings.settings.general[key];
  if (!(await settings.saveSummaryOptions({ pdfOption: { key, value } }))) {
    status.value = 'reader.pdfError';
  }
}
const status = ref<'reader.pdfError' | 'reader.saved' | 'reader.invalid' | 'reader.failed'>();
useVideoMask(() => true);
onMounted(() => dialog.value?.showModal());
function close() {
  if (!busy.value) emit('close');
}
// A different set of options invalidates both the visible page and the save buffer.
watch([() => ({ ...props }), retry], async ([doc], _, cleanup) => {
  ready.value = false;
  failed.value = false;
  file.value = undefined;
  let stale = false;
  let task: Awaited<ReturnType<typeof openPdfPreview>> | undefined;
  cleanup(() => {
    stale = true;
    void task?.destroy();
  });
  try {
    const bytes = await renderMeetingPdf(doc);
    if (stale) return;
    task = await openPdfPreview(bytes);
    if (stale) return void task.destroy();
    const pdf = await task.promise;
    if (stale) return;
    page.value = Math.min(page.value, pdf.numPages);
    file.value = { pdf, bytes };
  } catch {
    if (!stale) failed.value = true;
  }
}, { immediate: true });

watch([file, page], async ([current, number], _, cleanup) => {
  ready.value = false;
  if (!current || !canvas.value) return;
  const target = canvas.value;
  let stale = false;
  let render: { cancel(): void } | undefined;
  cleanup(() => {
    stale = true;
    render?.cancel();
  });
  try {
    const sheet = await current.pdf.getPage(number);
    if (stale) return;
    const size = sheet.getViewport({ scale: 3 });
    target.width = Math.ceil(size.width);
    target.height = Math.ceil(size.height);
    const job = sheet.render({ canvas: target, viewport: size });
    render = job;
    await job.promise;
    if (stale) return;
    viewport.value?.scrollTo(0, 0);
    ready.value = true;
  } catch {
    if (!stale) failed.value = true;
  }
});
async function download() {
  if (!ready.value || !file.value || busy.value || settings.summaryOptionsSaving) return;
  busy.value = true;
  status.value = undefined;
  try {
    const result = await saveMeetingPdf(props, file.value.bytes);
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
  grid-template-rows: auto minmax(0, 1fr);
  width: min(1100px, 95vw);
  height: min(94vh, 980px);
  margin: auto;
  padding: 0;
  overflow: hidden;
  pointer-events: auto;
  font-size: 14px;
}
dialog::backdrop { background: #060a13a6; backdrop-filter: blur(5px); }
.body, .viewer { display: grid; min-height: 0; min-width: 0; }
.body { grid-template-columns: minmax(0,1fr) 278px; }
.viewer { grid-template-rows: auto minmax(0,1fr); }
.toolbar, .tools, button { display: flex; align-items: center; }
.toolbar { @apply justify-between px-4 py-2 bg-fg/[0.035] border-b border-fg/10; }
.tools { @apply rounded-xl bg-surface border border-fg/10 text-xs px-0.5; }
button { @apply justify-center rounded-lg p-2 hover:bg-fg/5 disabled:opacity-40 disabled:cursor-default; }
button svg { width: 17px; height: 17px; flex: none; }
button[aria-pressed=true] { @apply text-accent bg-accent/10; }
.viewport {
  @apply bg-fg/[0.075];
  display: flex;
  overflow: auto;
  padding: 18px;
  scrollbar-gutter: stable both-edges;
}
canvas { display: block; max-width: none; height: auto; flex: none; margin: auto; align-self: flex-start; }
aside { @apply flex flex-col p-5 border-l border-fg/10 overflow-auto; }
.choices { @apply mt-3 mb-4; }
.choices button { @apply w-full text-left gap-3 py-4 px-1; }
.choices button + button { @apply border-t border-fg/10 rounded-none; }
small { @apply block text-xs text-fg/60 mt-1; }
.track { @apply w-8 p-0.5 rounded-full bg-fg/30 shrink-0; }
.track span { @apply block size-3.5 bg-white rounded-full shadow-sm transition-transform; }
[aria-checked=true] .track { @apply bg-accent; }
[aria-checked=true] .track span { transform: translateX(100%); }
.notice { @apply text-xs text-fg/65 mt-auto mb-3 text-center; }
.save { @apply shrink-0 rounded-xl gap-2 py-3 font-semibold bg-accent text-surface hover:opacity-90; }
@media(max-width: 830px) {
  .body { grid-template-columns: minmax(0,1fr); grid-template-rows: minmax(0,1fr) auto; }
  aside { @apply grid grid-cols-[1fr_auto] px-4 py-2 gap-1 items-center; }
  aside h3, small, .choices svg { display: none; }
  .choices { @apply flex flex-wrap col-span-2 m-0 justify-between; }
  .choices button { @apply w-auto gap-2 py-2 text-xs; }
  .choices button + button { border: 0; }
  .notice { @apply m-0 text-left; }
  .save { @apply px-4 py-2; }
}
</style>
