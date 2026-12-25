import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { translate as t } from '@/composables/useI18n';
import { formatTime } from '@/utils/formatters';
import { taskColumn } from '@/utils/summaryReading';
import { pdfName, type Moment } from '@/utils/meetingReader';
import type { SummarySection, InlinePart } from '@/utils/summaryMarkdown';
import logo from '../../src-tauri/icons/64x64.png?inline';

export interface MeetingDocument {
  title: string;
  duration: string;
  speakers?: string;
  date: string;
  warning: string;
  sections: SummarySection[];
  moments: Moment[];
}

// Keep individual citations for playback. PDF ranges span the first and last
// consecutive references to the same summary text.
export function pdfTimeline(moments: Moment[]) {
  const rows: { start: number; title: string; time: string }[] = [];
  for (const { start, title } of moments) {
    const last = rows.at(-1);
    if (last && last.title === title) {
      last.time = formatTime(last.start) + '–' + formatTime(start);
    } else {
      rows.push({ start, title, time: formatTime(start) });
    }
  }
  return rows;
}

const color = '#175dc8';
// PDF line breaking treats whole Thai runs as one word. Insert opportunities
// at language boundaries before layout so long passages can span pages.
const segmenter =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('th', { granularity: 'word' }) : null;
function wrap(text: string) {
  if (!segmenter || !/[ก-๛]/.test(text)) return text;
  return Array.from(segmenter.segment(text), (part) => part.segment).join('\u200b');
}
function rich(parts: InlinePart[]): Content {
  return {
    text: parts.map((p) =>
      p.type === 'stamp'
        ? { text: ' [' + p.label + ']', color, fontSize: 10 }
        : { text: wrap(p.text), bold: p.type === 'bold' },
    ),
  };
}
function definition(doc: MeetingDocument): TDocumentDefinitions {
  const content: Content[] = [
    {
      columns: [
        { image: logo, width: 27 },
        { text: 'Velo', bold: true, fontSize: 18, margin: [8, 0, 0, 0] },
        {
          text: t('workspace.summaryTitle'),
          alignment: 'right',
          color,
          bold: true,
          margin: [0, 5, 0, 0],
        },
      ],
    },
    {
      canvas: [
        { type: 'line', x1: 0, y1: 12, x2: 510, y2: 12, lineWidth: 0.7, lineColor: '#dae2ee' },
      ],
    },
    { text: wrap(doc.title), fontSize: 22, bold: true, margin: [0, 19, 0, 2] },
    {
      text: [doc.date, doc.duration].filter(Boolean).join('   /   '),
      color: '#536581',
      fontSize: 11,
      margin: [0, 0, 0, 10],
    },
  ];
  if (doc.speakers) content.push({ text: wrap(doc.speakers), margin: [0, 0, 0, 8] });
  if (doc.warning)
    content.push({ text: wrap(doc.warning), color: '#964500', margin: [0, 0, 0, 8] });
  for (const section of doc.sections) {
    const decision = section.kind === 'decisions';
    if (section.title)
      content.push({
        text: wrap(section.title),
        headlineLevel: 1,
        bold: true,
        fontSize: 15,
        color: decision ? color : '#17253b',
        margin: [0, 11, 0, 5],
      });
    for (const node of section.nodes) {
      if (node.type === 'subheading')
        content.push({ text: wrap(node.text), bold: true, margin: [0, 6, 0, 2] });
      else if (node.type === 'table') {
        const body = [
          node.headers.map((header) => ({
            text: wrap(header.replace(/\*\*/g, '')),
            bold: true,
            fillColor: '#eff4fa',
          })),
          ...node.rows.map((row) => row.map(rich)),
        ];
        const task = section.kind === 'actions' ? taskColumn(node.headers) : -1;
        const widths = node.headers.map((_, index) => index === task ? '52%' : '*');
        content.push({
          table: { headerRows: 1, widths, body },
          layout: {
            vLineWidth: () => 0,
            hLineWidth: () => 0.6,
            hLineColor: () => '#dae2ee',
            paddingTop: () => 5,
            paddingBottom: () => 5,
            paddingLeft: () => 6,
            paddingRight: () => 6,
          },
          fontSize: 10,
          margin: [0, 4, 0, 6],
        });
      } else
        content.push({
          stack: [rich(node.parts)],
          margin: [node.type === 'bullet' ? node.depth * 12 : 0, 0, 0, 5],
        });
    }
  }
  if (doc.moments.length) {
    content.push({
      text: t('reader.timeline'),
      headlineLevel: 1,
      bold: true,
      fontSize: 15,
      margin: [0, 15, 0, 7],
    });
    const rows = pdfTimeline(doc.moments);
    const timeWidth = Math.max(62, ...rows.map(row => row.time.length * 6 + 10));
    for (const m of rows)
      content.push({
        unbreakable: true,
        columns: [
          { text: m.time, width: timeWidth, noWrap: true, color, bold: true, fontSize: 10 },
          { text: wrap(m.title), width: '*', fontSize: 11 },
        ],
        margin: [0, 0, 0, 7],
      });
  }
  return {
    pageSize: 'A4',
    pageMargins: [42, 40, 42, 55],
    info: { title: doc.title, author: 'Velo' },
    content,
    pageBreakBefore: (node, layout) =>
      node.headlineLevel === 1 &&
      layout.getFollowingNodesOnPage().length === 0 &&
      layout.getNodesOnNextPage().length > 0,
    defaultStyle: { font: 'Plex', fontSize: 12, lineHeight: 1.15, color: '#233451' },
    footer: (page, pages) => ({
      text: 'Velo    /    ' + t('reader.page', { page, pages }),
      alignment: 'right',
      fontSize: 10,
      color: '#536581',
      margin: [42, 15, 42, 0],
    }),
  };
}

async function loadWriter() {
  const [{ default: pdf }, regular, bold] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('../../public/fonts/choices/IBMPlexSansThai-Regular.ttf?inline'),
    import('../../public/fonts/choices/IBMPlexSansThai-SemiBold.ttf?inline'),
  ]);
  pdf.addVirtualFileSystem({
    'regular.ttf': regular.default.split(',')[1],
    'bold.ttf': bold.default.split(',')[1],
  });
  pdf.addFonts({ Plex: { normal: 'regular.ttf', bold: 'bold.ttf' } });
  pdf.setUrlAccessPolicy(() => false);
  return pdf;
}
let writer: ReturnType<typeof loadWriter> | undefined;
export async function renderMeetingPdf(doc: MeetingDocument): Promise<Uint8Array> {
  const pdf = await (writer ??= loadWriter().catch((e) => {
    writer = undefined;
    throw e;
  }));
  return new Uint8Array(await pdf.createPdf(definition(doc)).getBuffer());
}
export async function saveMeetingPdf(doc: MeetingDocument, previewBytes?: Uint8Array) {
  const path = await save({
    defaultPath: pdfName(doc.title),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (!path) return 'cancel';
  if (!/\.pdf$/i.test(path)) return 'invalid';
  const bytes = previewBytes ?? await renderMeetingPdf(doc);
  await writeFile(path, bytes);
  return 'saved';
}
