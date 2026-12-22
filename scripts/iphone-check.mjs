// Prova dell'app su iPhone (WebKit, il motore di Safari) alle misure di alcuni iPhone.
// Serve la build in dist/ (npm run build) e Playwright: in CI "npx playwright install --with-deps webkit".
// Solo dati inventati: archivio nuovo con password di prova e dati di esempio. Nessun dato reale.
// Uso: node scripts/iphone-check.mjs [cartella-schermate]   (BROWSER=chromium per provarla senza WebKit)
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

// Importa non è più una scheda in basso: si apre dal pulsante in alto in Movimenti
async function openTab(page, label) {
  if (label === 'Importa') {
    await page.click('.tabbar button:has-text("Movimenti")');
    await page.click('[data-tour="importa"]');
  } else await page.click(`.tabbar button:has-text("${label}")`);
}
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

const PHONES = process.env.PHONES ? process.env.PHONES.split(',') : ['iPhone SE', 'iPhone 15', 'iPhone 15 Pro Max'];
const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) failures.push(what);
};

await mkdir(OUT, { recursive: true });
const browser = await engine.launch();

for (const name of process.env.DEMO_ONLY ? [] : PHONES) {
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

  // 3. Archivio nuovo con password di prova
  await page.fill('input[autocomplete="nickname"]', 'Prova');
  const pins = page.locator('input[type="password"]');
  await pins.nth(0).fill('prova-2468');
  await pins.nth(1).fill('prova-2468');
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
  // 1.9.0: in apertura la liquidità di oggi con la barra libera/impegnata e i bottoni del periodo
  check(await page.isVisible('.free-card .free-bar') && (await page.locator('.free-card button[role=radio]').count()) === 6, 'liquidità di oggi con barra e bottoni 1D…1Y');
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
    await openTab(page, label);
    await page.waitForTimeout(250);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const wide = over > 1 ? await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5 && !e.closest('.tabbar')).slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')} (${Math.round(e.getBoundingClientRect().right)}px) «${(e.textContent ?? '').trim().slice(0, 30)}»`).join(' | ')) : '';
    check(over <= 1, `${label}: nessuno scorrimento orizzontale (${over}px)${wide ? ' → ' + wide : ''}`);
    if (name === 'iPhone 15' || process.env.ALL_SHOTS) await shot(`5-${label.toLowerCase()}`);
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
  await page.click('button.row:has-text("Backup, password")');
  check(await page.isVisible('text=Avvisi delle scadenze'), 'avvisi delle scadenze via Calendario');
  check(await page.isVisible('text=Salva backup'), 'pulsante "Salva backup"');
  await page.click('button:has-text("Aggiungi al Calendario")');
  await page.waitForSelector('.file-ready');
  check(/quadra-scadenze\.ics/.test(await page.textContent('.file-ready .file-name')), 'calendario pronto (.ics)');
  await shot('7-calendario');
  await page.click('.file-ready button[aria-label="Chiudi"]');
  // esportazione dei dati: anche su iPhone passa da "Salva in File"
  // (1.12: in Backup restano CSV e JSON; PDF ed Excel escono solo da Altro › Report)
  const exportOne = async (sel, label, ext) => {
    await page.click(sel);
    await page.waitForSelector('.file-ready', { timeout: 30_000 });
    check(new RegExp(`\\.${ext}$`).test((await page.textContent('.file-ready .file-name')) ?? ''), `esporta ${label} pronto`);
    await page.click('.file-ready button[aria-label="Chiudi"]');
  };
  await exportOne('.export-actions button:has-text("CSV")', 'CSV', 'csv');
  await exportOne('.export-actions button:has-text("JSON")', 'JSON', 'json');
  await page.click('.export-actions button:has-text("Report")');
  await exportOne('button:has-text("Salva in PDF")', 'PDF', 'pdf');
  await exportOne('button:has-text("Salva in Excel")', 'Excel', 'xlsx');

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

// Giro con i dati di esempio (inventati) per confrontare le schermate con l'app Android
{
  const dev = playwright.devices[PHONES[1] ?? PHONES[0]];
  const ctx = await browser.newContext({ ...dev, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true }));
  const page = await ctx.newPage();
  const demoErrors = [];
  page.on('pageerror', (e) => demoErrors.push(String(e)));
  const shot = (step) => page.screenshot({ path: join(OUT, `demo-${step}.png`) });
  await page.goto(BASE);
  await page.click('text=dati di esempio');
  await page.waitForSelector('.tabbar', { timeout: 30_000 });
  // anche con i dati di esempio parte la guida introduttiva: si salta, altrimenti copre i tasti
  if (await page.waitForSelector('.tour', { timeout: 5_000 }).catch(() => null)) await page.click('.tour button:has-text("Salta")');
  await page.waitForTimeout(500);
  await shot('01-cruscotto');
  await page.evaluate(() => window.scrollTo(0, 700));
  await shot('02-cruscotto-giu');
  const tabs = ['Movimenti', 'Importa', 'Conti', 'Piano', 'Altro'];
  let n = 3;
  for (const label of tabs) {
    if (label !== 'Importa' && !(await page.locator(`.tabbar button:has-text("${label}")`).count())) continue;
    await openTab(page, label);
    await page.waitForTimeout(400);
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(`${String(n++).padStart(2, '0')}-${label.toLowerCase()}`);
  }
  // due conti in più: con più di 4 conti la scelta del conto diventa un pulsante che apre il pannello (come su Android)
  for (const nome of ['Conto prova A', 'Conto prova B']) {
    await page.click('.tabbar button:has-text("Conti")');
    await page.click('button[aria-label="Nuovo conto"]');
    await page.fill('.sheet input[placeholder^="es. Conto"]', nome);
    await page.click('.sheet button.btn.primary:has-text("Salva")');
    await page.waitForTimeout(300);
  }
  // Importazione: CSV, Excel e PDF di prova (tests/fixtures), come li sceglierebbe l'utente da File
  for (const [file, expect] of [['prova-movimenti.csv', 3], ['prova-movimenti.xlsx', 4], ['prova-movimenti.pdf', 5]]) {
    await openTab(page, 'Importa');
    await page.waitForTimeout(300);
    // la scelta del conto è sempre a pulsanti, anche con tanti conti
    const chip = page.locator('.page .card').first().locator('.acc-pick[aria-label="Conto prova A"]');
    check(await chip.isVisible(), 'conti come pulsanti che scorrono nell’importazione (anche con 6 conti)');
    await chip.click();
    await page.waitForTimeout(200);
    check((await chip.getAttribute('aria-checked')) === 'true' && !(await page.isVisible('.sheet-backdrop')), 'conto scelto con un tocco, senza pannello');
    if (file.endsWith('.csv')) await shot(`${String(n++).padStart(2, '0')}-scelta-conto`);
    await page.setInputFiles('input[type="file"]', join(process.cwd(), 'tests', 'fixtures', file));
    const go = page.locator('button.btn.primary.wide:has-text("Importa")').first();
    const ok = await go.waitFor({ timeout: 15_000 }).then(() => true).catch(() => false);
    const err = ok ? '' : ((await page.locator('.error, [role="alert"]').allTextContents()).join(' ') || 'nessun pulsante Importa');
    if (ok) await shot(`${String(n++).padStart(2, '0')}-import-${file.split('.').pop()}`);
    if (ok) await go.click();
    const toast = ok ? await page.waitForSelector(`text=Importati ${expect} movimenti`, { timeout: 10_000 }).then(() => true).catch(() => false) : false;
    check(ok && toast, `importazione ${file}${err ? ': ' + err : ''}`);
  }
  // tutte le sotto-schermate: i selettori in alto di ogni scheda e le voci di Altro
  for (const label of ['Cruscotto', 'Movimenti', 'Conti', 'Piano']) {
    const t = page.locator(`.tabbar button:has-text("${label}")`);
    if (!(await t.count())) continue;
    await t.click();
    await page.waitForTimeout(300);
    const seg = page.locator('.page .segmented').first();
    const k = (await seg.count()) ? await seg.locator('button').count() : 0;
    for (let i = 0; i < k; i++) {
      await page.locator('.page .segmented').first().locator('button').nth(i).click();
      await page.waitForTimeout(250);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 1) check(false, `${label} › vista ${i + 1}: scorrimento orizzontale ${over}px`);
    }
  }
  await page.click('.tabbar button:has-text("Altro")');
  await page.waitForTimeout(300);
  const rows = await page.locator('.page button.row').count();
  let visited = 0;
  for (let i = 0; i < rows; i++) {
    await page.click('.tabbar button:has-text("Altro")');
    await page.waitForTimeout(200);
    const back = page.locator('.page-head button[aria-label="Indietro"]');
    if (await back.count()) await back.first().click();
    await page.waitForTimeout(200);
    const r = page.locator('.page button.row').nth(i);
    if (!(await r.count())) continue;
    const title = (await r.textContent())?.trim().slice(0, 30);
    await r.click();
    await page.waitForTimeout(300);
    visited++;
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 1) check(false, `Altro › ${title}: scorrimento orizzontale ${over}px`);
    // eventuale finestra aperta: si chiude
    await page.keyboard.press('Escape').catch(() => undefined);
  }
  check(visited >= 5, `aperte ${visited} voci di Altro`);
  // Calendario con un solo conto acceso: conto proposto nel nuovo movimento; cambiandolo si accende l'altro conto
  {
    await page.click('.tabbar button:has-text("Movimenti")');
    await page.click('.view-switch button:has-text("Calendario")');
    await page.click('.acc-strip .acc-chip.all');
    const names = (await page.locator('.acc-strip .acc-chip:not(.all) .acc-chip-name').allTextContents()).map((t) => t.trim());
    const [first, second] = names;
    await page.click(`.acc-strip .acc-chip:has-text("${first}")`);
    await page.waitForTimeout(300);
    await shot(`${String(n++).padStart(2, '0')}-calendario-un-conto`);
    await page.click('.cal-add');
    await page.waitForSelector('.sheet');
    const accField = page.locator('.sheet .field').filter({ hasText: 'Conto' }).first();
    const shown = ((await accField.locator('.acc-pick.on').first().getAttribute('aria-label')) ?? '').trim();
    check(shown === first, `nuovo movimento dal calendario: conto proposto "${shown}" (atteso "${first}")`);
    // cambio conto
    if (await accField.locator('.picker-btn').count()) {
      await accField.locator('.picker-btn').click();
      await page.click(`.sheet [role="option"][aria-label="${second}"]`);
    } else await accField.locator(`.acc-pick[aria-label="${second}"]`).click();
    await page.fill('.sheet input[inputmode="decimal"]', '30');
    await page.fill('.sheet .field:has-text("Descrizione") input', 'Pizza di prova');
    // spesa condivisa con un amico inventato
    await page.click('.sheet .share-check input');
    await page.fill('.sheet .share-row input[list="share-names"]', 'Amico Prova');
    await page.fill('.sheet .share-row input[inputmode="decimal"]', '15');
    await shot(`${String(n++).padStart(2, '0')}-spesa-condivisa`);
    await page.click('.sheet button.btn.primary:has-text("Salva")');
    check(await page.waitForSelector('.sheet:has-text("Spesa condivisa salvata")', { timeout: 5_000 }).then(() => true).catch(() => false), 'spesa condivisa salvata con proposta WhatsApp');
    await shot(`${String(n++).padStart(2, '0')}-condivisa-whatsapp`);
    await page.click('.sheet button:has-text("Fatto")');
    await page.waitForTimeout(300);
    const on = (await page.locator('.acc-strip .acc-chip.on .acc-chip-name').allTextContents()).map((t) => t.trim());
    check(on.length === 1 && on[0] === second, `cambiato conto: in alto ora è acceso "${on.join(', ')}" (atteso "${second}")`);
    // la quota dell'amico: apro la spesa, "Ha pagato", scelgo il conto
    await page.click('.card button.row.tx:has-text("Pizza di prova") >> nth=0');
    await page.waitForSelector('.sheet .shared-card');
    await page.click('.sheet .shared-card button:has-text("Ha pagato")');
    await page.click(`.sheet .acc-pick[aria-label="${first}"]`);
    await shot(`${String(n++).padStart(2, '0')}-ha-pagato`);
    await page.click('.sheet button.btn.primary:has-text("Salda")');
    check(await page.waitForSelector('text=credito chiuso', { timeout: 5_000 }).then(() => true).catch(() => false), 'credito saldato su un conto con un tocco');
    await page.keyboard.press('Escape').catch(() => undefined);
    // conto sbagliato: si sposta la spesa (con la quota dell'amico) su un altro conto con un tocco
    await page.click('.card button.row.tx:has-text("Pizza di prova") >> nth=0');
    await page.waitForSelector('.sheet');
    const moveField = page.locator('.sheet .field').filter({ hasText: 'Conto' }).first();
    check(!(await moveField.locator('.picker-btn').count()), 'conti come pulsanti anche nel movimento già salvato');
    await moveField.locator(`.acc-pick[aria-label="${first}"]`).click();
    await shot(`${String(n++).padStart(2, '0')}-sposta-conto`);
    await page.click('.sheet button.btn.primary:has-text("Salva")');
    check(await page.waitForSelector(`text=Spostato su ${first}`, { timeout: 5_000 }).then(() => true).catch(() => false), 'movimento spostato su un altro conto');
    await page.keyboard.press('Escape').catch(() => undefined);
    // con "Tutti" il conto non è proposto e "Tutti" resta acceso
    await page.click('.acc-strip .acc-chip.all');
    await page.click('.cal-add');
    await page.waitForSelector('.sheet');
    const acc2 = page.locator('.sheet .field').filter({ hasText: 'Conto' }).first();
    check(!(await acc2.locator('.acc-pick.on').count()) && ((await acc2.locator('.picker-btn.empty').count()) > 0 || !(await acc2.locator('.picker-btn').count())), 'con "Tutti" il conto si sceglie');
    await page.keyboard.press('Escape').catch(() => undefined);
    await page.waitForTimeout(200);
  }
  check(demoErrors.length === 0, `dati di esempio senza errori JavaScript${demoErrors.length ? ': ' + demoErrors.join(' | ') : ''}`);

  await page.click('.tabbar button:has-text("Movimenti")');
  await page.click('.fab');
  await page.waitForTimeout(400);
  await shot(`${String(n++).padStart(2, '0')}-nuovo-movimento`);
  // 1.5.3: la data non si può svuotare (prima il movimento finiva sotto "NaN undefined")
  await page.fill('.sheet input[type="date"]', '').catch(() => undefined);
  check(/^\d{4}-\d{2}-\d{2}$/.test(await page.inputValue('.sheet input[type="date"]')), 'la data del movimento non resta vuota');
  await ctx.close();
}

await browser.close();
server.close();
console.log(failures.length ? `\n${failures.length} controlli non superati` : '\nTutti i controlli superati');
process.exit(failures.length ? 1 : 0);
