// Screenshot per il documento completo di Quadra (docs/QUADRA.md e PDF), solo con i dati di esempio dell'app.
// Mai dati reali. Uso: npm run build && npm run doc:shots   →   immagini in docs/img/
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import playwright from 'playwright';

const DIST = process.env.DIST ?? join(process.cwd(), 'dist');
const OUT = join(process.cwd(), 'docs', 'img');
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

const browser = await playwright.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce', colorScheme: 'light' });
const page = await ctx.newPage();
page.on('dialog', (d) => void d.dismiss());
const done = [];
page.setDefaultTimeout(8_000);

async function shot(name, go) {
  try {
    await go();
    await page.waitForTimeout(500);
    await writeFile(join(OUT, `${name}.jpg`), await page.screenshot({ type: 'jpeg', quality: 78 }));
    done.push(name);
  } catch (e) {
    console.log(`✗ ${name}: ${String(e).split('\n')[0]}`);
  }
}
const top = () => page.evaluate(() => window.scrollTo(0, 0));
const tab = async (label) => { await page.click(`.tabbar button:has-text("${label}")`); await top(); };
const seg = (label) => page.click(`.page .segmented button:has-text("${label}")`);
const closeSheet = async () => {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const x = page.locator('.sheet [aria-label="Chiudi"], .sheet button:has-text("Chiudi")').first();
  if (await x.isVisible().catch(() => false)) await x.click();
};
const altro = async (row) => {
  await tab('Altro');
  const back = page.locator('.page-head button[aria-label="Indietro"]');
  if (await back.isVisible().catch(() => false)) await back.click();
  await page.click(`.page .row:has-text("${row}")`);
  await top();
};
const scrollTo = (sel) => page.locator(sel).first().scrollIntoViewIfNeeded();

await page.goto(BASE);
await page.waitForSelector('.lock-card');
await shot('00-accesso', async () => {});
await page.click('text=dati di esempio');
await page.waitForSelector('.tabbar', { timeout: 30_000 });
if (await page.waitForSelector('.tour', { timeout: 4_000 }).catch(() => null)) {
  await shot('01-guida', async () => {});
  await page.click('.tour button:has-text("Salta")');
}
await page.addStyleTag({ content: '.banner.demo, .toast { display: none !important; }' });

await shot('02-cruscotto', top);
await shot('03-cruscotto-torta', () => scrollTo('.pie-card'));
await shot('04-movimenti-lista', () => tab('Movimenti'));
await shot('05-movimento-aperto', async () => { await page.locator('.page .list .row').first().click(); await page.waitForSelector('.sheet'); });
await closeSheet();
await shot('06-movimenti-tabella', () => seg('Tabella'));
await shot('07-movimenti-calendario', () => seg('Calendario'));
await seg('Lista');
await shot('08-nuovo-movimento', async () => { await page.click('button.fab'); await page.waitForSelector('.sheet'); });
await closeSheet();
await shot('09-importa', async () => { await tab('Movimenti'); await page.click('[data-tour="importa"]'); await top(); });
await shot('10-conti', () => tab('Conti'));
await shot('11-conti-prestiti', () => scrollTo('h2:has-text("Mutui")'));
await shot('12-piano-scadenze', () => tab('Piano'));
await shot('13-voce-pianificata', async () => { await page.locator('.page .list .row').first().click(); await page.waitForSelector('.sheet'); });
await closeSheet();
await shot('14-abbonamenti', async () => { await top(); await seg('Abbonamenti'); });
await shot('15-affitti', () => seg('Affitti'));
await shot('16-budget', () => seg('Budget'));
await shot('17-previsione', () => seg('Previsione'));
await shot('18-altro', () => tab('Altro'));
await shot('19-report', async () => { await page.click('.page .row:has-text("Report")'); });
await shot('20-backup', () => altro('Backup'));
await shot('21-categorie', () => altro('Categorie'));
await shot('22-regole', () => altro('Regole'));
await shot('23-feedback', () => altro('feedback'));
// 1.14: giroconto rapido con etichette, buoni pasto, promemoria delle spese
const chip = (name) => page.click(`.acc-strip .acc-chip:has-text("${name}")`);
await shot('25-giroconto-rapido', async () => {
  await tab('Movimenti');
  await chip('Conto corrente');
  await chip('Carta prepagata');
  await page.click('button.fab');
  await page.waitForSelector('.sheet');
});
await closeSheet();
await shot('26-spesa-buoni', async () => {
  await page.click('.acc-strip .acc-chip.all');
  await chip('Buoni pasto');
  await page.click('button.fab');
  await page.waitForSelector('.sheet');
});
await closeSheet();
await page.click('.acc-strip .acc-chip.all').catch(() => undefined);
await shot('27-conto-buoni', async () => {
  await tab('Conti');
  await page.locator('.page .row:has-text("Buoni pasto")').first().click();
  await page.waitForSelector('.sheet');
});
await closeSheet();
await shot('28-flussi', async () => {
  await tab('Cruscotto');
  await page.evaluate(() => { const c = document.querySelector('.flows-card'); if (c) window.scrollTo(0, c.getBoundingClientRect().top + window.scrollY - 70); });
});
// il promemoria delle spese si vede solo nell'app Android (sul sito c'è il Calendario per iPhone)
await shot('24-cruscotto-notte', async () => {
  await tab('Altro');
  const back = page.locator('.page-head button[aria-label="Indietro"]');
  if (await back.isVisible().catch(() => false)) await back.click();
  await page.click('.theme-swatch.dark');
  await tab('Cruscotto');
});

await browser.close();
server.close();
console.log(`${done.length} immagini in ${OUT}`);
