import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

export async function openPdfPreview(bytes: Uint8Array) {
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdf.GlobalWorkerOptions.workerSrc = workerUrl;
  // PDF.js transfers ownership of its input to the worker. Keep the original for export.
  return pdf.getDocument({ data: bytes.slice(), useSystemFonts: false });
}
