// Lettura dei PDF sul dispositivo (pdf.js, Mozilla). Caricato solo quando si sceglie un PDF.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs';
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
import type { PdfPage } from './pdfTable';

// Il motore gira nella pagina invece che in un worker separato: nessun file da caricare a parte (WebView, offline).
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;

export class PdfPasswordError extends Error {}

/** Testo con posizione di ogni pagina, pronto per pdfTable.ts. */
export async function readPdfPages(data: Uint8Array): Promise<PdfPage[]> {
  const task = pdfjs.getDocument({ data, useSystemFonts: true, disableFontFace: true, verbosity: 0 });
  try {
    const doc = await task.promise;
    const pages: PdfPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: PdfPage = [];
      for (const it of content.items) {
        if (!('str' in it) || !it.str.trim()) continue;
        const [a, b, , , x, y] = pdfjs.Util.transform(view.transform, it.transform);
        if (Math.abs(b) > Math.abs(a) * 0.1) continue; // scritte in verticale sul margine
        items.push({ s: it.str, x, y, w: it.width, h: it.height || Math.abs(a) });
      }
      pages.push(items);
      page.cleanup();
    }
    return pages;
  } catch (e) {
    if ((e as Error)?.name === 'PasswordException') throw new PdfPasswordError();
    throw e;
  } finally {
    await task.destroy();
  }
}
