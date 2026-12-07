// Screenshot del README: solo dati di esempio inventati (famiglia "Mario Rossi" di src/domain/demo.ts,
// fatture finte di tests/fixtures, "Azienda agricola Esempio" con P.IVA di fantasia). Mai dati reali.
// Uso: npm run build && node scripts/readme-shots.mjs   → docs/screenshot/*.jpg
// Rifare gli screenshot dopo ogni cambio visibile dell'interfaccia.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';
const playwright = createRequire(import.meta.url)('playwright');
const ROOT = process.cwd(); const OUT = process.argv[2] ?? join(ROOT, 'docs', 'screenshot'); const DSF = Number(process.env.DSF ?? 1.5);
const FMT = { type: 'jpeg', quality: 82 };
const DIST = join(ROOT, 'dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, ''); if (!p || p === '.') p = 'index.html';
  try { const b = await readFile(join(DIST, p)); res.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404).end(); }
}).listen(0);
const BASE = `http://localhost:${server.address().port}/`;
await mkdir(OUT, { recursive: true });
const browser = await playwright.chromium.launch();
const opts = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: DSF, reducedMotion: 'reduce', locale: 'it-IT', timezoneId: 'Europe/Rome' };
const errors = [];
const W = (ms = 350) => new Promise((r) => setTimeout(r, ms));

// 1. Schermata iniziale (archivio nuovo) e guida introduttiva
{
  const ctx = await browser.newContext(opts); const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE); await page.waitForSelector('.lock-card'); await W(600);
  await page.screenshot({ path: join(OUT, '01-benvenuto.jpg'), ...FMT });
  await ctx.close();
}
const ctx = await browser.newContext(opts); const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
const shot = async (name) => { await W(); await page.screenshot({ path: join(OUT, `${name}.jpg`), ...FMT }); console.log('✓', name); };
const tab = async (label) => { await page.click(`.tabbar button:has-text("${label}")`); await W(); await page.evaluate(() => window.scrollTo(0, 0)); };
const seg = async (text) => { await page.locator('.page .segmented button', { hasText: text }).first().click(); await W(); await page.evaluate(() => window.scrollTo(0, 0)); };
const scrollTo = async (sel) => { await page.locator(sel).first().evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 70)); await W(); };
const back = async () => { const b = page.locator('.page-head button[aria-label="Indietro"]'); if (await b.count()) await b.first().click(); await W(); };
const closeSheet = async () => { await page.keyboard.press('Escape'); await W(); if (await page.isVisible('.sheet')) { const x = page.locator('.sheet button[aria-label="Chiudi"]'); if (await x.count()) await x.first().click(); await W(); } };

await page.goto(BASE);
await page.click('text=dati di esempio');
await page.waitForSelector('.tabbar', { timeout: 30000 });
if (await page.waitForSelector('.tour', { timeout: 5000 }).catch(() => null)) { await shot('02-guida'); await page.click('.tour button:has-text("Salta")'); }
await W(600);

// Cruscotto
await shot('03-cruscotto');
await page.addStyleTag({ content: '.banner.demo{display:none!important}' });
await page.evaluate(() => window.scrollTo(0, 760)); await shot('04-cruscotto-giu');
await page.evaluate(() => window.scrollTo(0, 1600)); await shot('05-cruscotto-giu2');
await seg('Statistiche'); await shot('06-statistiche');
await page.evaluate(() => window.scrollTo(0, 760)); await shot('06b-statistiche-giu');
await seg('Panoramica');
await page.click('[data-tour="occhio"]'); await shot('07-saldi-nascosti'); await page.click('[data-tour="occhio"]');

// Movimenti
await tab('Movimenti'); await shot('10-movimenti');
await seg('Tabella'); await shot('11-movimenti-tabella');
await seg('Calendario'); await shot('12-movimenti-calendario');
await seg('Lista');
await page.locator('button.row.tx').nth(2).click(); await W(500); await shot('13-movimento');
await closeSheet();

// Importa
await tab('Importa'); await shot('20-importa');
await page.locator('.page .card').first().locator('.chip-opt').first().click().catch(() => {});
await page.setInputFiles('input[type="file"]', join(ROOT, 'tests', 'fixtures', 'prova-movimenti.csv'));
await page.locator('button.btn.primary.wide:has-text("Importa")').first().waitFor({ timeout: 15000 }).catch(() => {});
await shot('21-importa-anteprima');
await page.evaluate(() => window.scrollTo(0, 700)); await shot('22-importa-anteprima-giu');
await tab('Cruscotto'); // abbandona l'import senza salvare

// Conti
await tab('Conti'); await shot('30-conti');
await page.evaluate(() => window.scrollTo(0, 650)); await shot('30b-conti-giu');
await page.evaluate(() => window.scrollTo(0, 1300)); await shot('30c-conti-giu2');
await page.locator('button.acc-row').first().click(); await W(500); await shot('31-conto'); await closeSheet();

// Piano
await tab('Piano');
for (const [k, n] of [['Scadenze', '40'], ['Abbonamenti', '41'], ['Budget', '42'], ['Spesa', '43'], ['Insieme', '44'], ['Previsione', '45'], ['Calcolatori', '46']]) { await seg(k); await shot(`${n}-piano-${k.toLowerCase()}`); }

// Altro
await tab('Altro'); await shot('60-altro');
const rowShot = async (txt, name) => { await tab('Altro'); await back(); await page.locator('.page button.row', { hasText: txt }).first().click(); await W(500); await shot(name); };
await rowShot('Backup, PIN', '62-backup');
await rowShot('Categorie', '63-categorie');
await rowShot('Regole automatiche', '64-regole');
await rowShot('Aiuto AI', '65-aiuto-ai');
await rowShot('Manda un feedback', '66-feedback'); await closeSheet();
await rowShot('Privacy e note legali', '67-privacy');
// Impresa agricola di esempio (nome e numeri inventati)
await rowShot('Partita IVA e impresa', '68-impresa-profilo');
await page.fill('input[placeholder="es. Azienda agricola Rossi"]', 'Azienda agricola Esempio');
await page.fill('input[placeholder="11 cifre"]', '01234567890');
await page.click('button.btn.primary:has-text("Attiva lo spazio Impresa")'); await W(600);
// conto aziendale di prova
await tab('Conti'); await page.click('button:has-text("+ Nuovo conto")');
await page.fill('.sheet input[placeholder^="es. Conto"]', 'Conto aziendale');
await page.locator('.sheet .segmented button', { hasText: 'Impresa' }).click();
await page.click('.sheet button.btn.primary:has-text("Salva")'); await W(6000);
await tab('Impresa');
await page.setInputFiles('input[aria-label="File delle fatture"]', ['fattura-emessa.xml', 'fattura-ricevuta.xml'].map((f) => join(ROOT, 'tests', 'fixtures', f)));
await W(4500);

await tab('Impresa');
for (const [k, n] of [['Fatture', '50'], ['IVA', '51'], ['Tasse', '52'], ['Finanza', '53'], ['Campo', '54'], ['Lavoro', '55']]) { await seg(k); await shot(`${n}-impresa-${k.toLowerCase()}`); }
await tab('Conti'); await shot('32-conti-ambiti');
await tab('Cruscotto'); await shot('08-cruscotto-ambiti');

// Tema scuro
await page.click('.theme-btn'); await W(); await shot('09-cruscotto-scuro');
await page.click('.theme-btn');
console.log(errors.length ? 'ERRORI: ' + errors.join(' | ') : 'nessun errore JS');
await browser.close(); server.close();
