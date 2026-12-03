// Prova dell'app su iPhone (WebKit, il motore di Safari) alle misure di alcuni iPhone.
// Serve la build in dist/ (npm run build) e Playwright: in CI "npx playwright install --with-deps webkit".
// Solo dati inventati: archivio nuovo con PIN di prova e dati di esempio. Nessun dato reale.
// Uso: node scripts/iphone-check.mjs [cartella-schermate]   (BROWSER=chromium per provarla senza WebKit)
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import playwright from 'playwright';

const DIST = join(process.cwd(), 'dist');
const OUT = process.argv[2] ?? 'iphone-shots';
const engine = process.env.BROWSER === 'chromium' ? playwright.chromium : playwright.webkit;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '');
  try {
    const body = await readFile(join(DIST, path === '' || path === '.' ? 'index.html' : path));
    res.writeHead(200, { 'content-type': TYPES[extname(path === '' || path === '.' ? 'index.html' : path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0);
const BASE = `http://localhost:${server.address().port}/`;

const PHONES = ['iPhone SE', 'iPhone 15', 'iPhone 15 Pro Max'];
const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) failures.push(what);
};

await mkdir(OUT, { recursive: true });
const browser = await engine.launch();

for (const name of PHONES) {
  const dev = playwright.devices[name];
  const ctx = await browser.newContext({ ...dev, acceptDownloads: true, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const tag = name.replace(/\s+/g, '-');
  const shot = (step) => page.screenshot({ path: join(OUT, `${tag}-${step}.png`) });
  console.log(`\n${name} (${dev.viewport.width}×${dev.viewport.height})`);

  // 1. In Safari (non ancora installata): icona, schermate di avvio e invito ad aggiungerla alla Home
  await page.goto(BASE);
  await page.waitForSelector('.lock-card');
  check(await page.evaluate(() => document.documentElement.classList.contains('ios')), 'riconosciuto come iPhone');
  const icon = await page.getAttribute('link[rel="apple-touch-icon"]', 'href');
  check((await page.request.get(new URL(icon, BASE).href)).ok(), 'apple-touch-icon raggiungibile');
  const splash = await page.$$eval('link[rel="apple-touch-startup-image"]', (l) => l.map((x) => x.getAttribute('href')));
  check(splash.length >= 10, `${splash.length} schermate di avvio`);
  const matched = await page.$$eval('link[rel="apple-touch-startup-image"]', (l) => l.filter((x) => matchMedia(x.media).matches).length);
  check(engine !== playwright.webkit || matched === 1, `una schermata di avvio per questa misura (${matched})`);
  check((await page.request.get(new URL(splash[0], BASE).href)).ok(), 'schermata di avvio raggiungibile');
  check(await page.isVisible('.ios-install'), 'invito "Aggiungi alla schermata Home" in Safari');
  await shot('1-safari');

  // 2. Come app dalla Home (navigator.standalone): niente invito
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true }));
  await page.reload();
  await page.waitForSelector('.lock-card');
  check(!(await page.isVisible('.ios-install')), 'dalla Home: niente invito');
  check(await page.evaluate(() => document.documentElement.classList.contains('ios-app')), 'modalità app dalla Home');
  const fs = await page.$$eval('input:not([type=checkbox]):not([type=file])', (l) => l.map((i) => parseFloat(getComputedStyle(i).fontSize)));
  check(fs.every((f) => f >= 16), `campi a 16 px o più (niente zoom): ${[...new Set(fs)].join(', ')}`);
  await shot('2-blocco');

  // 3. Archivio nuovo con PIN di prova
  await page.fill('input[autocomplete="given-name"]', 'Prova');
  const pins = page.locator('input[type="password"]');
  await pins.nth(0).fill('246810');
  await pins.nth(1).fill('246810');
  await page.click('button.btn.primary.wide');
  await page.waitForSelector('.tabbar, .ob, .onboarding, main:not(.lock)', { timeout: 30_000 });
  await shot('3-dopo-pin');
  // configurazione guidata: un conto di prova, poi avanti fino a "Inizia"
  for (let i = 0; i < 10; i++) {
    if (await page.isVisible('.ob-acc')) {
      if (!(await page.locator('.ob-acc.on').count())) await page.locator('.ob-acc').first().click();
    }
    const next = page.locator('.ob-actions button.primary, button.btn.primary.wide:has-text("Continua"), button:has-text("Inizia")').first();
    if (!(await next.count()) || !(await next.isVisible())) break;
    await next.click();
    await page.waitForTimeout(250);
  }
  // guida introduttiva: compare da sola la prima volta, si salta con un tocco
  const tour = await page.waitForSelector('.tour', { timeout: 5_000 }).catch(() => null);
  check(!!tour, 'guida introduttiva al primo avvio');
  if (tour) {
    await shot('4a-guida');
    await page.click('.tour button:has-text("Salta")');
    check(!(await page.isVisible('.tour')), 'guida saltata');
  }
  check(await page.isVisible('.tabbar'), 'app aperta con la barra in basso');
  const topOver = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.topbar > *')].map((e) => e.getBoundingClientRect().right)) - window.innerWidth);
  check(topOver <= 0.5, `tasti in alto dentro lo schermo (${Math.round(topOver)}px)`);
  // nascondi i saldi: nessuna cifra in euro sullo schermo, poi di nuovo visibili
  await page.click('[data-tour="occhio"]');
  await page.waitForTimeout(150);
  const shown = await page.evaluate(() => (document.querySelector('.content')?.textContent ?? '').match(/\d[\d.]*,\d{2}\s?€/g) ?? []);
  check(shown.length === 0, `saldi nascosti${shown.length ? ': ' + shown.slice(0, 3).join(', ') : ''}`);
  if (name === 'iPhone 15') await shot('4b-saldi-nascosti');
  await page.click('[data-tour="occhio"]');
  await shot('4-cruscotto');

  // 4. Nessuna pagina più larga dello schermo, in ogni scheda
  for (const label of ['Movimenti', 'Importa', 'Conti', 'Piano', 'Altro', 'Cruscotto']) {
    await page.click(`.tabbar button:has-text("${label}")`);
    await page.waitForTimeout(250);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const wide = over > 1 ? await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5 && !e.closest('.tabbar')).slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')} (${Math.round(e.getBoundingClientRect().right)}px) «${(e.textContent ?? '').trim().slice(0, 30)}»`).join(' | ')) : '';
    check(over <= 1, `${label}: nessuno scorrimento orizzontale (${over}px)${wide ? ' → ' + wide : ''}`);
    if (name === 'iPhone 15') await shot(`5-${label.toLowerCase()}`);
  }

  // 5. Backup: pannello "Salva in File" al posto di Download/Quadra
  await page.click('button[aria-label="Salva e fai il backup"]');
  await page.waitForSelector('.file-ready', { timeout: 30_000 });
  check(/\.finbak/.test(await page.textContent('.file-ready .file-name')), 'backup pronto con "Salva in File"');
  await shot('6-backup');
  const dl = page.waitForEvent('download', { timeout: 10_000 }).catch(() => null);
  await page.click('.file-ready button:has-text("Apri")');
  const d = await dl;
  check(!!d && /\.finbak$/.test(d.suggestedFilename()), 'il file di backup si apre/scarica');
  check(!(await page.isVisible('.file-ready')), 'pannello chiuso dopo l’apertura');

  // 6. Scadenze nel Calendario (.ics) da Altro › Backup
  await page.click('.tabbar button:has-text("Altro")');
  await page.click('button.row:has-text("Backup, PIN")');
  check(await page.isVisible('text=Avvisi delle scadenze'), 'avvisi delle scadenze via Calendario');
  check(await page.isVisible('text=Salva backup'), 'pulsante "Salva backup"');
  await page.click('button:has-text("Aggiungi al Calendario")');
  await page.waitForSelector('.file-ready');
  check(/quadra-scadenze\.ics/.test(await page.textContent('.file-ready .file-name')), 'calendario pronto (.ics)');
  await shot('7-calendario');
  await page.click('.file-ready button[aria-label="Chiudi"]');
  // esportazione dei dati: anche su iPhone passa da "Salva in File"
  for (const [btn, ext] of [['CSV', 'csv'], ['Excel', 'xlsx'], ['JSON', 'json'], ['PDF', 'pdf']]) {
    await page.click(`.export-actions button:has-text("${btn}")`);
    await page.waitForSelector('.file-ready', { timeout: 30_000 });
    check(new RegExp(`\\.${ext}$`).test((await page.textContent('.file-ready .file-name')) ?? ''), `esporta ${btn} pronto`);
    await page.click('.file-ready button[aria-label="Chiudi"]');
  }

  // 7. Tema scuro
  await page.click('.theme-btn');
  await page.waitForTimeout(150);
  check((await page.getAttribute('html', 'data-theme')) === 'dark', 'tema scuro');
  await page.click('.tabbar button:has-text("Cruscotto")');
  await shot('8-scuro');
  await page.click('.theme-btn');

  check(errors.length === 0, `nessun errore JavaScript${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

await browser.close();
server.close();
console.log(failures.length ? `\n${failures.length} controlli non superati` : '\nTutti i controlli superati');
process.exit(failures.length ? 1 : 0);
