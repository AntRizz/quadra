// Collaudo "da estraneo": un robot tocca ogni pulsante dell'app (schede, viste, voci di Altro, pannelli
// che si aprono) e segnala errori JavaScript, schermate in errore, "NaN"/"undefined" a schermo, avvisi
// "Non è andata" e pagine più larghe del telefono. Poi prova a fondo l'import e il backup con password.
// Solo dati inventati (dati di esempio dell'app e file di prova). Nessun dato reale.
// Uso: npm run build && node scripts/robot.mjs [solo-crawl|solo-flussi|solo-guida]
import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import playwright from 'playwright';

const DIST = join(process.cwd(), 'dist');
const ONLY = process.argv[2] ?? '';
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

const problems = [];
let checks = 0;
const check = (ok, what) => {
  checks++;
  if (!ok) {
    problems.push(what);
    console.log(`✗ ${what}`);
  } else if (process.env.VERBOSE) console.log(`✓ ${what}`);
};

// pulsanti da non toccare nel giro automatico: cancellano, escono o mandano qualcosa fuori dall'app
const DANGER = /elimina|cancella|annulla|svuota|blocca|esci|ripristina|togli|disattiva|ricomincia|inizia da zero|abbonati|abbonamento|whatsapp|segnala|^manda|condividi|invia|chiedi a|altra app|organizza con|crea il mio archivio|consenso|gestisci|copia|stampa|apri .*calendario|scarica backup|salva backup|cambia pin|codice di recupero|esporta|tutto in pdf|pdf|excel|csv|json|\.ics|calendario \(|rifai la guida|guida/i;

const browser = await playwright.chromium.launch();
const tmp = await mkdtemp(join(tmpdir(), 'quadra-robot-'));

async function newPage() {
  const ctx = await browser.newContext({ ...playwright.devices['Pixel 7'], acceptDownloads: true, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404|Failed to load resource/.test(m.text())) errors.push(`console: ${m.text().slice(0, 200)}`); });
  page.on('dialog', (d) => void (d.type() === 'prompt' ? d.dismiss() : d.dismiss()));
  return { ctx, page, errors };
}

async function skipTour(page) {
  if (await page.waitForSelector('.tour', { timeout: 3_000 }).catch(() => null)) await page.click('.tour button:has-text("Salta")');
}

async function createArchive(page, pin = 'prova-2468') {
  await page.goto(BASE);
  await page.waitForSelector('.lock-card');
  await page.fill('input[autocomplete="nickname"]', 'Robot');
  const pins = page.locator('input[type="password"]');
  await pins.nth(0).fill(pin);
  await pins.nth(1).fill(pin);
  await page.click('button.btn.primary.wide');
  await page.waitForSelector('.tabbar, .ob', { timeout: 30_000 });
  for (let i = 0; i < 12; i++) {
    if (await page.isVisible('.ob-acc')) {
      if (!(await page.locator('.ob-acc.on').count())) await page.locator('.ob-acc').first().click();
    }
    const next = page.locator('.ob-actions button.primary, button.btn.primary.wide:has-text("Continua"), button:has-text("Inizia")').first();
    if (!(await next.count()) || !(await next.isVisible())) break;
    await next.click();
    await page.waitForTimeout(200);
  }
  await skipTour(page);
  await page.waitForSelector('.tabbar');
}

async function openDemo(page) {
  await page.goto(BASE);
  await page.click('text=dati di esempio');
  await page.waitForSelector('.tabbar', { timeout: 30_000 });
  await skipTour(page);
}

/** Problemi visibili adesso: schermata in errore, NaN/undefined, avviso di errore, pagina troppo larga. */
async function screenIssues(page, where, errors) {
  const s = await page.evaluate(() => {
    const txt = document.querySelector('.content')?.innerText ?? '';
    const sheet = [...document.querySelectorAll('.sheet, .modal')].map((e) => e.innerText).join(' ');
    const toast = document.querySelector('.toast')?.textContent ?? '';
    return {
      crash: !!document.querySelector('.crash'),
      crashText: document.querySelector('.crash-detail')?.textContent ?? '',
      bad: (txt + ' ' + sheet).match(/.{0,30}\b(NaN|undefined|null|Infinity|\[object Object\])\b.{0,20}/)?.[0] ?? null,
      toast: /non è andata|errore/i.test(toast) ? toast : null,
      over: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  check(!s.crash, `${where}: schermata in errore ${s.crashText}`);
  check(!s.bad, `${where}: a schermo «${s.bad}»`);
  check(!s.toast, `${where}: avviso «${s.toast}»`);
  check(s.over <= 1, `${where}: pagina più larga dello schermo (${s.over}px)`);
  if (errors.length) {
    check(false, `${where}: errore JavaScript ${errors.join(' | ')}`);
    errors.length = 0;
  }
}

const TABS = ['Cruscotto', 'Movimenti', 'Importa', 'Conti', 'Piano', 'Altro'];

let lastWhere = '';
async function goTab(page, label) {
  await closeSheets(page);
  if (await page.isVisible('.lock-card')) {
    // un pulsante ha riportato alla schermata del PIN (es. cambio profilo): si rientra
    console.log(`(schermata del PIN dopo «${lastWhere}»: rientro)`);
    if (await page.isVisible('text=Sblocca')) {
      await page.fill('.lock-card input[type=password]', 'prova-2468');
      await page.click('button:has-text("Sblocca")');
    } else await page.click('text=dati di esempio');
    await page.waitForSelector('.tabbar', { timeout: 30_000 });
    await skipTour(page);
  }
  if (!(await page.locator('.tabbar').isVisible().catch(() => false))) {
    await closeSheets(page);
    if (await page.isVisible('.tour')) await page.click('.tour button:has-text("Salta")').catch(() => undefined);
    if (!(await page.locator('.tabbar').isVisible().catch(() => false))) {
      await page.screenshot({ path: join(tmp, 'bloccato.png') });
      throw new Error(`barra in basso sparita dopo «${lastWhere}» (schermata in ${join(tmp, 'bloccato.png')})`);
    }
  }
  const other = label === 'Cruscotto' ? 'Altro' : 'Cruscotto';
  try {
    await page.click(`.tabbar button:has-text("${other}")`, { timeout: 5_000 });
    // Importa non è più una scheda: si apre dal pulsante in alto in Movimenti
    if (label === 'Importa') {
      await page.click('.tabbar button:has-text("Movimenti")', { timeout: 5_000 });
      await page.click('[data-tour="importa"]', { timeout: 5_000 });
    } else await page.click(`.tabbar button:has-text("${label}")`, { timeout: 5_000 });
  } catch (e) {
    await page.screenshot({ path: join(tmp, 'bloccato.png') });
    const html = await page.evaluate(() => { const b = document.querySelector('.tabbar button')?.getBoundingClientRect(); const top = b ? document.elementFromPoint(b.x + 5, b.y + 5) : null; const chain = []; for (let e = top; e; e = e.parentElement) chain.push(`${e.tagName}.${[...e.classList].join('.')}`); return chain.join(' < '); });
    throw new Error(`scheda ${label} non raggiungibile dopo «${lastWhere}» ${join(tmp, 'bloccato.png')} ${html}`);
  }
  await page.waitForTimeout(120);
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** Testi dei pulsanti toccabili in un contenitore, con il loro indice (stesso ordine a ogni giro). */
async function buttonList(page, scope) {
  return page.$$eval(`${scope} button:not([disabled])`, (bs, danger) => bs.map((b, i) => {
    const t = (b.getAttribute('aria-label') || b.innerText || b.title || '').trim().replace(/\s+/g, ' ').slice(0, 50);
    const r = b.getBoundingClientRect();
    return { i, t, visible: r.width > 0 && r.height > 0, danger: new RegExp(danger, 'i').test(t) };
  }), DANGER.source);
}

async function closeSheets(page) {
  for (let k = 0; k < 4; k++) {
    if (!(await page.locator('.sheet, .modal').count())) return;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(80);
    if (!(await page.locator('.sheet, .modal').count())) return;
    const close = page.locator('.sheet button[aria-label="Chiudi"]').last();
    if (await close.count()) await close.click({ timeout: 2_000 }).catch(() => undefined);
    await page.waitForTimeout(80);
  }
  if (await page.locator('.sheet').count()) {
    const t = await page.locator('.sheet h2').last().innerText().catch(() => '?');
    await page.screenshot({ path: join(tmp, 'pannello.png') });
    check(false, `pannello «${t}» non si chiude né con Esc né con ✕ dopo «${lastWhere}» (${join(tmp, 'pannello.png')})`);
    await page.reload();
    await page.waitForSelector('.tabbar, .lock-card', { timeout: 30_000 });
  }
}

/** Giro completo: in ogni scheda tocca ogni pulsante e, se si apre un pannello, ogni pulsante del pannello. */
async function crawl(page, errors, label, enter = async () => undefined, depth = 2) {
  let clicks = 0;
  const reset = async () => { await closeSheets(page); await goTab(page, label); await enter(); };
  await reset();
  await screenIssues(page, label, errors);
  const list = (await buttonList(page, '.content')).filter((b) => b.visible && !b.danger);
  const seen = new Set();
  for (const b of list) {
    const key = b.t;
    if (seen.has(key) && /^\d|^[+−-]?\s?\d/.test(key)) continue; // righe di elenco simili: basta la prima
    seen.add(key);
    await reset();
    const target = page.locator('.content button:not([disabled])').nth(b.i);
    if (!(await target.count()) || !(await target.isVisible().catch(() => false))) continue;
    if (((await target.innerText().catch(() => '')) || (await target.getAttribute('aria-label')) || '').trim().replace(/\s+/g, ' ').slice(0, 50) !== b.t) continue;
    await target.click({ timeout: 2_000 }).catch(() => undefined);
    clicks++;
    await page.waitForTimeout(150);
    const where = `${label} › ${b.t}`;
    lastWhere = where;
    await screenIssues(page, where, errors);
    if (depth > 1 && (await page.locator('.sheet').count())) {
      const inner = (await buttonList(page, '.sheet')).filter((x) => x.visible && !x.danger && !/chiudi|salva|conferma|aggiungi|crea/i.test(x.t));
      for (const x of inner.slice(0, 25)) {
        const btn = page.locator('.sheet button:not([disabled])').nth(x.i);
        if (!(await btn.count())) break;
        await btn.click({ timeout: 1_500 }).catch(() => undefined);
        clicks++;
        await page.waitForTimeout(100);
        lastWhere = `${where} › ${x.t}`;
        await screenIssues(page, lastWhere, errors);
        if (!(await page.locator('.sheet').count())) break;
      }
    }
  }
  return clicks;
}

async function crawlAll(page, errors, tag) {
  let total = 0;
  for (const label of TABS) {
    if (label !== 'Importa' && !(await page.locator(`.tabbar button:has-text("${label}")`).count())) continue;
    total += await crawl(page, errors, label);
  }
  // Altro: ogni voce del menu ha la sua pagina
  await goTab(page, 'Altro');
  const rows = await page.$$eval('.content button.row', (bs) => bs.map((b) => b.innerText.split('\n')[0].trim()));
  for (const r of rows) {
    if (DANGER.test(r)) continue;
    total += await crawl(page, errors, 'Altro', async () => {
      await page.click(`.content button.row:has-text("${r}")`).catch(() => undefined);
      await page.waitForTimeout(120);
    }).catch((e) => { check(false, `Altro › ${r}: il robot si è bloccato (${String(e).slice(0, 100)})`); return 0; });
  }
  // Piano, Movimenti e Conti hanno viste interne (pulsanti segmentati): un giro anche su ognuna
  for (const label of ['Piano', 'Movimenti', 'Conti']) {
    if (!(await page.locator(`.tabbar button:has-text("${label}")`).count())) continue;
    await goTab(page, label);
    const segs = await page.$$eval('.content .segmented button, .content .seg button, .content .subnav button', (bs) => bs.map((b) => b.innerText.trim()).filter(Boolean));
    for (const s of [...new Set(segs)].slice(0, 20)) {
      total += await crawl(page, errors, label, async () => {
        await page.click(`.content .segmented button:has-text("${s}"), .content .seg button:has-text("${s}"), .content .subnav button:has-text("${s}")`, { timeout: 1_500 }).catch(() => undefined);
        await page.waitForTimeout(120);
      }, 1).catch(() => 0);
    }
  }
  console.log(`${tag}: ${total} tocchi`);
}

// ---------- Flussi a mano: import e backup ----------
const csv = (rows) => 'Data;Descrizione;Importo;Saldo\n' + rows.map((r) => r.join(';')).join('\n') + '\n';

async function importFile(page, accountName, path) {
  await goTab(page, 'Importa');
  const strip = page.locator(`.content .acc-strip button:has-text("${accountName}")`);
  if (await strip.count()) await strip.first().click();
  else {
    // più di 4 conti: pulsante che apre il pannello dei conti
    await page.locator('.content .field').first().locator('button').first().click();
    await page.click(`.sheet button:has-text("${accountName}")`);
  }
  await page.setInputFiles('.content input[type=file]', path);
  await page.waitForSelector('.import-preview', { timeout: 10_000 });
  return page.innerText('.import-preview');
}

async function flows() {
  const { ctx, page, errors } = await newPage();
  await createArchive(page);
  // due conti di prova
  for (const [nome, saldo] of [['Conto robot', '1000'], ['Carta robot', '0']]) {
    await goTab(page, 'Conti');
    await page.click('button[aria-label="Nuovo conto"]');
    await page.fill('.sheet input[placeholder^="es. Conto"]', nome);
    const bal = page.locator('.sheet input[inputmode="decimal"]').first();
    if (await bal.count()) await bal.fill(saldo);
    await page.click('.sheet button.btn.primary:has-text("Salva")');
    await page.waitForTimeout(200);
  }
  await screenIssues(page, 'conti creati', errors);

  // spese scritte a mano prima dell'estratto
  const manual = [['Spesa robot', '42,50'], ['Benzina robot', '18,00'], ['Fantasma robot', '7,77', 9]];
  for (const [desc, amt, ago = 6] of manual) {
    await goTab(page, 'Movimenti');
    await page.click('button.fab');
    await page.waitForSelector('.sheet');
    const sheet = page.locator('.sheet');
    await sheet.locator('input[inputmode="decimal"]').first().fill(amt);
    await sheet.getByLabel('Descrizione').fill(desc);
    const acc = sheet.locator('.acc-strip button:has-text("Conto robot")');
    if (await acc.count()) await acc.first().click();
    // data: qualche giorno fa (il file della banca le registra dopo)
    const d = new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10);
    const date = sheet.locator('input[type=date]').first();
    if (await date.count()) await date.fill(d);
    await sheet.locator('button.btn.primary:has-text("Salva")').first().click();
    await page.waitForTimeout(200);
    await closeSheets(page);
  }
  await screenIssues(page, 'spese a mano', errors);

  // ricerca: la lente apre il campo, filtra per parola e per importo, la ✕ rimette tutto
  const found = () => page.locator('.page .row.tx').count();
  await page.click('.search-chip');
  await page.fill('.tx-search input', 'ROBOT benz');
  await page.waitForTimeout(200);
  check(await found() === 1, 'ricerca per parole: trova solo la benzina');
  await page.fill('.tx-search input', '42,5');
  await page.waitForTimeout(200);
  check(await found() === 1, 'ricerca per importo: trova solo la spesa');
  await page.fill('.tx-search input', 'inesistente');
  await page.waitForTimeout(200);
  check(await found() === 0 && await page.locator('text=Nessun movimento trovato').count() === 1, 'ricerca senza risultati: lo dice');
  await page.click('button[aria-label="Chiudi la ricerca"]');
  await page.waitForTimeout(200);
  check(await found() === 3, 'ricerca chiusa: tornano tutti i movimenti');

  // 1.10.0: pressione lunga su un movimento = selezione multipla, il + in basso si nasconde
  await goTab(page, 'Movimenti');
  const firstTx = page.locator('.row.tx').first();
  const box = await firstTx.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await page.waitForTimeout(200);
    check(await page.locator('.bulk-bar').isVisible().catch(() => false), 'pressione lunga: si apre la selezione');
    check((await page.locator('.bulk-bar b').textContent().catch(() => ''))?.includes('1 selezionato'), 'pressione lunga: il movimento è selezionato');
    check(!(await page.locator('.sheet').count()), 'pressione lunga: non apre il movimento');
    check(!(await page.locator('button.fab').isVisible().catch(() => false)), 'selezione: il + in basso è nascosto');
    await page.click('button.select-btn');
    await page.waitForTimeout(200);
    check(await page.locator('button.fab').isVisible().catch(() => false), 'fine selezione: torna il +');
  }
  const it = (daysAgo) => { const d = new Date(Date.now() - daysAgo * 864e5); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; };
  const f1 = join(tmp, 'estratto-robot-1.csv');
  await writeFile(f1, csv([
    [it(10), 'STIPENDIO ROBOT', '1500,00', ''],
    [it(5), 'POS SUPERMERCATO ROBOT', '-42,50', ''],
    [it(4), 'POS DISTRIBUTORE ROBOT', '-17,95', ''], // a mano 18,00: arrotondata
    [it(3), 'POS PIZZERIA ROBOT', '-30,00', ''],
    [it(2), 'CANONE ROBOT', '-9,99', '2399,51'],
  ]));
  let pv = await importFile(page, 'Conto robot', f1);
  check(/3 movimenti nuovi/.test(pv), `riepilogo: 3 nuovi (${pv.replace(/\n/g, ' / ')})`);
  check(/2 erano già scritti/.test(pv), 'riepilogo: 2 già scritti a mano, uno con importo arrotondato');
  check(/Togli 1 voce scritta a mano/.test(pv), 'riepilogo: la voce che la banca non ha verrà tolta');
  check(/Saldo del conto/.test(pv) && /2\.399,51/.test(pv), 'riepilogo: saldo dopo = saldo del file');
  await page.click('button:has-text("Conferma: importa in")');
  await page.waitForSelector('text=Fatto');
  await screenIssues(page, 'import 1', errors);
  // l'unione è già fatta: si vede cosa è stato unito, si annulla e ricompare la riga della banca
  const merged = page.locator('.match-doubts:has-text("Li avevi già scritti: 2 uniti")');
  check(await merged.count() === 1, 'dopo l’import: elenco dei 2 doppioni uniti da soli');
  check(/18,00/.test(await merged.innerText()) && /17,95/.test(await merged.innerText()), 'unione: mostra importo a mano e importo della banca');
  const aside = page.locator('.match-doubts:has-text("Tolta 1 voce scritta a mano")');
  check(/Fantasma robot/.test(await aside.innerText().catch(() => '')), 'dopo l’import: si vede la voce tolta, con «Rimetti»');
  await page.screenshot({ path: join(tmp, 'import-fatto.png'), fullPage: true });
  // Annulla l'import e rifallo: le tre voci a mano tornano, poi di nuovo il file
  await page.click('button:has-text("Annulla l’import")');
  await page.waitForTimeout(200);
  await goTab(page, 'Movimenti');
  check(await page.locator('.page .row.tx').count() === 3, 'annulla import: tornano le 3 voci scritte a mano');
  await importFile(page, 'Conto robot', f1);
  await page.click('button:has-text("Conferma: importa in")');
  await page.waitForSelector('text=Fatto');
  // saldo del conto dopo l'unione: resta quello del file
  await goTab(page, 'Conti');
  const contiTxt = await page.innerText('.content');
  check(/2\.399,51/.test(contiTxt), 'saldo del conto = saldo del file dopo l’unione');

  // sposta la pizzeria sulla carta e reimporta lo stesso file
  await goTab(page, 'Movimenti');
  await page.click('.content button.row:has-text("PIZZERIA ROBOT")');
  await page.waitForSelector('.sheet');
  await page.click('.sheet .acc-strip button:has-text("Carta robot")');
  await page.locator('.sheet button.btn.primary:has-text("Salva")').first().click();
  await page.waitForTimeout(200);
  await closeSheets(page);
  pv = await importFile(page, 'Conto robot', f1);
  check(/0 movimenti nuovi/.test(pv) && /1 già presente su un altro conto/.test(pv), `reimport: spostato riconosciuto (${pv.replace(/\n/g, ' / ')})`);
  check(/Niente di nuovo/.test(pv), 'reimport: «Niente di nuovo da aggiungere»');
  check(/invariato/.test(pv), 'reimport: saldo invariato');
  await page.click('button:has-text("Conferma: importa in")');
  await page.waitForSelector('text=Fatto');
  await goTab(page, 'Movimenti');
  const n = await page.locator('.content button.row:has-text("PIZZERIA ROBOT")').count();
  check(n === 1, `pizzeria una volta sola dopo il reimport (${n})`);
  await screenIssues(page, 'reimport', errors);

  // due file insieme: il primo è riconosciuto dalle colonne, il secondo dal nome del conto
  const f2 = join(tmp, 'estratto-robot-2.csv');
  const f3 = join(tmp, 'carta robot.csv');
  await writeFile(f2, csv([[it(1), 'EDICOLA ROBOT', '-2,00', '2397,51']]));
  await writeFile(f3, `Data operazione;Causale;Uscite;Entrate\n${it(1)};LIBRERIA ROBOT;12,00;\n`);
  await goTab(page, 'Importa');
  await page.setInputFiles('.content input[type=file]', [f2, f3]);
  await page.waitForSelector('button:has-text("Conferma: importa in Conto robot")', { timeout: 5_000 }).catch(() => undefined);
  check(await page.isVisible('text=File 1 di 2') && await page.isVisible('text=riconosciuto dal file'), 'due file: conto del primo riconosciuto');
  await page.click('button:has-text("Conferma: importa in Conto robot")');
  await page.waitForSelector('button:has-text("Conferma: importa in Carta robot")', { timeout: 5_000 }).catch(() => undefined);
  check(await page.isVisible('text=File 2 di 2'), 'due file: passa da solo al secondo, conto riconosciuto');
  await page.fill('input[placeholder="Saldo che vedi in banca"]', '58,00');
  await page.click('button:has-text("Conferma: importa in Carta robot")');
  await page.waitForSelector('text=Fatto: Carta robot');
  check(await page.isVisible('text=Fatto: Conto robot') && /58,00/.test(await page.innerText('.content')), 'due file: due riepiloghi, saldo scritto a mano rispettato');
  await screenIssues(page, 'due file', errors);

  // il + cambia con il pannello
  for (const [tab, word, title] of [['Conti', 'Conto', 'Nuovo conto'], ['Piano', 'Scadenza', 'Nuova scadenza'], ['Cruscotto', 'Movimento', 'Nuovo movimento']]) {
    await goTab(page, tab);
    check((await page.innerText('button.fab')).includes(word), `+ in ${tab}: dice «${word}»`);
    await page.click('button.fab');
    check((await page.getAttribute('.sheet', 'aria-label').catch(() => '')) === title, `+ in ${tab}: apre «${title}»`);
    await closeSheets(page);
  }

  // password dei backup: impostala, scarica, ripristina in un altro telefono
  await goTab(page, 'Altro');
  await page.click('button.row:has-text("Backup, password")');
  await page.click('button:has-text("Imposta una password")');
  const pw = page.locator('.sheet input[type=password]');
  await pw.nth(0).fill('123456789012');
  await pw.nth(1).fill('123456789012');
  await page.click('.sheet button:has-text("Salva")');
  check(/numeri/.test(await page.innerText('.sheet .error').catch(() => '')), 'password solo numeri rifiutata');
  await pw.nth(0).fill('cavallo batteria robot');
  await pw.nth(1).fill('cavallo batteria robot');
  await page.click('.sheet button:has-text("Salva")');
  await page.waitForTimeout(200);
  check(await page.isVisible('text=Attiva.'), 'password dei backup attiva');
  const dl = page.waitForEvent('download', { timeout: 15_000 });
  await page.click('button:has-text("Scarica backup")');
  const file = join(tmp, 'robot.finbak');
  await (await dl).saveAs(file);
  const head = (await readFile(file)).subarray(0, 5).toString();
  check(head === 'FINP1', `backup con password (${head})`);
  await screenIssues(page, 'backup', errors);
  check(errors.length === 0, `flussi: nessun errore JavaScript ${errors.join(' | ')}`);
  await ctx.close();

  // telefono nuovo: ripristino con la password, poi PIN nuovo
  const b = await newPage();
  await b.page.goto(BASE);
  await b.page.waitForSelector('.lock-card');
  await b.page.click('text=Ripristina da un backup');
  await b.page.setInputFiles('.lock-card input[type=file]', file);
  await b.page.waitForSelector('text=Password dei backup');
  check((await b.page.getAttribute('.lock-card input[type=password]', 'inputmode')) !== 'numeric', 'ripristino: tastiera con le lettere per la password');
  await b.page.fill('.lock-card input[type=password]', 'prova-2468');
  await b.page.click('button:has-text("Ripristina")');
  await b.page.waitForSelector('.lock-card .error');
  check(/errata/.test(await b.page.innerText('.lock-card .error')), 'ripristino: la password del profilo non apre il backup con password');
  await b.page.fill('.lock-card input[type=password]', 'cavallo batteria robot');
  await b.page.click('button:has-text("Ripristina")');
  await b.page.waitForSelector('text=Scegli la password di questo telefono', { timeout: 30_000 });
  const p2 = b.page.locator('.lock-card input[type=password]');
  await p2.nth(0).fill('prova-1357');
  await p2.nth(1).fill('prova-1357');
  await b.page.click('button:has-text("Salva la password ed entra")');
  await b.page.waitForSelector('.tabbar', { timeout: 30_000 });
  await skipTour(b.page);
  await goTab(b.page, 'Conti');
  check(/Conto robot/.test(await b.page.innerText('.content')), 'ripristino: dati ritrovati');
  // riapertura col PIN nuovo
  await b.page.click('button[aria-label="Blocca"], button[aria-label*="Esci"]').catch(() => undefined);
  // con modifiche non ancora nel backup l'app chiede conferma: senza il "Sì" resta aperta e la ricarica
  // entro 5 minuti riapre la sessione senza PIN (voluto), quindi la schermata del PIN non arriverebbe
  if (await b.page.waitForSelector('#exit-title', { timeout: 2_000 }).catch(() => null)) await b.page.click('.modal button:has-text("Sì, esci")');
  await b.page.waitForSelector('.lock-card', { timeout: 10_000 }).catch(() => undefined);
  await b.page.reload();
  await b.page.waitForSelector('.lock-card');
  if (await b.page.isVisible('text=Sblocca')) {
    await b.page.fill('.lock-card input[type=password]', 'prova-1357');
    await b.page.click('button:has-text("Sblocca")');
    await b.page.waitForSelector('.tabbar', { timeout: 30_000 });
    check(true, 'riaperto col PIN nuovo');
  }
  check(b.errors.length === 0, `ripristino: nessun errore JavaScript ${b.errors.join(' | ')}`);
  await b.ctx.close();
}

/** Guida introduttiva: ogni passo si apre, illumina il suo tasto (se c'è a schermo), sta nello schermo e non dà errori. */
async function guida() {
  const { ctx, page, errors } = await newPage();
  await page.goto(BASE);
  await page.click('text=dati di esempio');
  await page.waitForSelector('.tour', { timeout: 30_000 });
  const total = Number((await page.innerText('.tour-count')).match(/di (\d+)/)?.[1] ?? 0);
  check(total >= 10, `guida: ${total} passi`);
  const lit = [];
  for (let i = 1; i <= total; i++) {
    const count = await page.innerText('.tour-count');
    check(count.startsWith(`${i} di`), `guida: passo ${i} («${count}»)`);
    const title = await page.innerText('#tour-title');
    const card = await page.locator('.tour-card').boundingBox();
    const vh = page.viewportSize().height;
    check(!!card && card.y >= 0 && card.y + card.height <= vh + 1, `guida «${title}»: la scheda esce dallo schermo`);
    const spot = await page.locator('.tour-spot').boundingBox().catch(() => null);
    if (spot) {
      lit.push(title);
      check(spot.y + spot.height > 0 && spot.y < vh, `guida «${title}»: tasto illuminato fuori dallo schermo`);
      // la scheda non copre il tasto illuminato
      check(!card || card.y >= spot.y + spot.height - 1 || card.y + card.height <= spot.y + 1, `guida «${title}»: la scheda copre il tasto`);
    }
    await screenIssues(page, `guida «${title}»`, errors);
    await page.click(`.tour button:has-text("${i === total ? 'Ho capito' : 'Avanti'}")`);
  }
  check(!(await page.isVisible('.tour')), 'guida: si chiude con «Ho capito»');
  for (const t of ['Cruscotto', 'Aggiungi a mano', 'Scegli i conti e fai un giroconto', 'Backup', 'Altro']) check(lit.includes(t), `guida: «${t}» illumina il suo tasto`);
  // si rivede da Altro e si salta
  await page.click('.tabbar button:has-text("Altro")');
  await page.click('text=Guida introduttiva');
  await page.waitForSelector('.tour', { timeout: 5_000 });
  check(/^1 di/.test(await page.innerText('.tour-count')), 'guida: riparte da Altro');
  await page.click('.tour button:has-text("Salta")');
  check(!(await page.isVisible('.tour')), 'guida: «Salta» la chiude');
  check(errors.length === 0, `guida: nessun errore JavaScript ${errors.join(' | ')}`);
  console.log(`Guida: ${total} passi, ${lit.length} con il tasto illuminato`);
  await ctx.close();
}

try {
  if (ONLY === 'solo-guida') await guida();
  else if (ONLY !== 'solo-flussi') {
    {
      const { ctx, page, errors } = await newPage();
      await openDemo(page);
      await crawlAll(page, errors, 'Dati di esempio');
      await ctx.close();
    }
    {
      const { ctx, page, errors } = await newPage();
      await createArchive(page);
      await crawlAll(page, errors, 'Archivio nuovo');
      await ctx.close();
    }
  }
  if (!ONLY || ONLY === 'solo-flussi') await flows();
  if (!ONLY) await guida();
} catch (e) {
  check(false, `il robot si è fermato: ${String(e).slice(0, 300)}`);
} finally {
  await browser.close();
  server.close();
}
console.log(`\n${checks} controlli, ${problems.length} problemi`);
process.exit(problems.length ? 1 : 0);
