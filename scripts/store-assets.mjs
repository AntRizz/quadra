// Immagini per la scheda di Google Play, dai dati di esempio (mai dati veri):
//  - 6 screenshot del telefono 1080×1920 (9:16, JPEG senza trasparenza) con una frase in alto
//  - feature graphic 1024×500 (JPEG)
//  - icona 512×512 (PNG 32 bit), dal disegno di public/icon.svg
// Uso: npm run build && node scripts/store-assets.mjs   →   file in docs/store/
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import playwright from 'playwright';

const DIST = process.env.DIST ?? join(process.cwd(), 'dist');
const OUT = join(process.cwd(), 'docs', 'store');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '');
  const file = p === '' || p === '.' ? 'index.html' : p;
  try {
    const body = await readFile(join(DIST, file));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0);
const BASE = `http://localhost:${server.address().port}/`;
await mkdir(OUT, { recursive: true });

const ACCENT = '#a9503a';
const CREAM = '#f6f1e8';
const INK = '#2b2622';
const SERIF = `'Source Serif 4', Georgia, serif`;

// [nome file, frase, come arrivarci]
const SHOTS = [
  ['01-cruscotto', 'Tutti i tuoi conti, a colpo d’occhio', async () => {}],
  ['02-movimenti', 'Movimenti in ordine, categorie automatiche', async (p) => tab(p, 'Movimenti')],
  ['03-statistiche', 'Dove vanno i tuoi soldi, mese per mese', async (p) => { await tab(p, 'Cruscotto'); await p.evaluate(() => document.querySelector('.pie-card')?.scrollIntoView({ block: 'start' })); }],
  ['04-conti', 'Conti, carte, mutui e patrimonio', async (p) => tab(p, 'Conti')],
  ['05-piano', 'Scadenze e rate: niente più sorprese', async (p) => tab(p, 'Piano')],
  ['06-budget', 'Budget del mese che si adatta a te', async (p) => { await tab(p, 'Piano'); await p.click('.page .segmented button:has-text("Budget")'); }],
];

async function tab(page, label) {
  await page.click(`.tabbar button:has-text("${label}")`);
}

const browser = await playwright.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, reducedMotion: 'reduce', colorScheme: 'light' });
const page = await ctx.newPage();
await page.goto(BASE);
await page.click('text=dati di esempio');
await page.waitForSelector('.tabbar', { timeout: 30_000 });
if (await page.waitForSelector('.tour', { timeout: 4_000 }).catch(() => null)) await page.click('.tour button:has-text("Salta")');
// niente striscia "dati di esempio" nelle immagini dello store
await page.addStyleTag({ content: '.banner.demo, .toast, .fab { display: none !important; }' });

const raw = {};
for (const [name, , go] of SHOTS) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await go(page);
  await page.waitForTimeout(600);
  raw[name] = (await page.screenshot({ type: 'png' })).toString('base64');
}

// composizione: frase in alto, schermata del telefono sotto con angoli arrotondati
const frame = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
for (const [name, caption] of SHOTS) {
  await frame.setContent(`<!doctype html><html><body style="margin:0;width:1080px;height:1920px;background:${CREAM};font-family:${SERIF};overflow:hidden">
    <div style="height:380px;display:flex;align-items:center;justify-content:center;padding:0 90px;text-align:center;color:${INK};font-size:74px;line-height:1.15;font-weight:600">${caption}</div>
    <div style="display:flex;justify-content:center"><img src="data:image/png;base64,${raw[name]}" style="width:860px;border-radius:44px;box-shadow:0 18px 60px rgb(0 0 0 / .18);border:10px solid ${INK}"></div>
  </body></html>`);
  await writeFile(join(OUT, `${name}.jpg`), await frame.screenshot({ type: 'jpeg', quality: 90 }));
}

// feature graphic 1024×500
const icon = await readFile(join(process.cwd(), 'public', 'icon.svg'), 'utf8');
const fg = await browser.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
await fg.setContent(`<!doctype html><html><body style="margin:0;width:1024px;height:500px;background:${CREAM};display:flex;align-items:center;gap:56px;padding:0 80px;box-sizing:border-box;font-family:${SERIF};color:${INK}">
  <div style="width:260px;height:260px;flex-shrink:0">${icon.replace('<svg ', '<svg width="260" height="260" ')}</div>
  <div><div style="font-size:96px;font-weight:700;line-height:1">Quadra</div>
  <div style="font-size:40px;line-height:1.25;margin-top:22px">I conti di casa,<br>solo sul tuo telefono.</div>
  <div style="font-size:26px;margin-top:22px;color:${ACCENT};font-family:Inter,Arial,sans-serif;font-weight:600">Nessun account · Dati cifrati · Offline</div></div>
</body></html>`);
await writeFile(join(OUT, 'feature-graphic.jpg'), await fg.screenshot({ type: 'jpeg', quality: 92 }));

// icona 512×512 con trasparenza
const ic = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
await ic.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${icon.replace('<svg ', '<svg width="512" height="512" ')}</body></html>`);
await writeFile(join(OUT, 'icona-512.png'), await ic.screenshot({ type: 'png', omitBackground: true }));

await browser.close();
server.close();
console.log(`Immagini dello store in ${OUT}`);
