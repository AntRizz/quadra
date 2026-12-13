// docs/QUADRA.md → PDF impaginato (A4) con le immagini di docs/img/.
// Uso: npm run doc:pdf [percorso del PDF]   (predefinito: docs/QUADRA.pdf, ignorato da git)
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { marked } from 'marked';
import playwright from 'playwright';

const DOCS = join(process.cwd(), 'docs');
const OUT = process.argv[2] ?? join(DOCS, 'QUADRA.pdf');
const md = await readFile(join(DOCS, 'QUADRA.md'), 'utf8');
const slug = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/<[^>]+>/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');
marked.use({ renderer: { heading({ tokens, depth }) { const text = this.parser.parseInline(tokens); return `<h${depth} id="${slug(text)}">${text}</h${depth}>\n`; } } });
const body = marked.parse(md);
const font = (f) => pathToFileURL(join(process.cwd(), 'node_modules', '@fontsource-variable', f)).href;
const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><base href="${pathToFileURL(DOCS).href}/">
<style>
@font-face { font-family: Inter; src: url(${font('inter/files/inter-latin-wght-normal.woff2')}) format('woff2'); font-weight: 100 900; }
@font-face { font-family: 'Source Serif 4'; src: url(${font('source-serif-4/files/source-serif-4-latin-wght-normal.woff2')}) format('woff2'); font-weight: 200 900; }
@page { size: A4; margin: 16mm 14mm 18mm; }
body { font-family: Inter, Arial, sans-serif; font-size: 10pt; line-height: 1.45; color: #2b2622; }
h1, h2, h3 { font-family: 'Source Serif 4', Georgia, serif; color: #2b2622; break-after: avoid; }
h1 { font-size: 22pt; color: #a9503a; margin: 0 0 8pt; }
body > h1:not(:first-child) { break-before: page; }
h2 { font-size: 15pt; border-bottom: 1.5pt solid #a9503a; padding-bottom: 3pt; margin-top: 18pt; }
h2[id^="8-"], h2[id^="12-"] { break-before: page; }
a { color: #a9503a; text-decoration: none; }
table { border-collapse: collapse; width: 100%; margin: 8pt 0; font-size: 8.6pt; break-inside: auto; }
th, td { border: .6pt solid #d9cfc0; padding: 3pt 5pt; vertical-align: top; text-align: left; }
th { background: #f6f1e8; }
tr { break-inside: avoid; }
code { font-family: 'DejaVu Sans Mono', monospace; font-size: 8.4pt; background: #f6f1e8; padding: 0 2pt; border-radius: 2pt; }
pre { background: #f6f1e8; padding: 7pt; border-radius: 4pt; font-size: 8pt; white-space: pre-wrap; break-inside: avoid; }
pre code { background: none; padding: 0; }
p:has(img) { display: flex; gap: 10pt; justify-content: center; break-inside: avoid; margin: 8pt 0; }
img { width: 54mm; height: auto; border: .8pt solid #2b2622; border-radius: 6pt; }
hr { border: none; border-top: .6pt solid #d9cfc0; margin: 12pt 0; }
li { margin: 2pt 0; }
</style></head><body>${body}</body></html>`;
const browser = await playwright.chromium.launch();
const page = await browser.newPage();
const tmp = join(DOCS, '.quadra-pdf.html');
await writeFile(tmp, html);
await page.goto(pathToFileURL(tmp).href, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.pdf({ path: OUT, format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="font-family:Arial;font-size:8px;color:#888;width:100%;text-align:center">Quadra 1.12 · documento completo · <span class="pageNumber"></span>/<span class="totalPages"></span></div>',
  margin: { top: '16mm', bottom: '18mm', left: '14mm', right: '14mm' } });
await browser.close();
await (await import('node:fs/promises')).rm(tmp);
console.log(`PDF: ${OUT}`);
