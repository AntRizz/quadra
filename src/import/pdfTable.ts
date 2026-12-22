// Dalla pagina di un PDF alla tabella dei movimenti. Un PDF non contiene tabelle: solo pezzi di testo con una posizione.
// Qui le righe e le colonne si ricostruiscono dalla geometria (chi sta sulla stessa riga, chi è incolonnato con chi),
// senza regole legate a una singola banca. Funzioni pure: la lettura del file è in pdf.ts.
import { parseAmount } from '../domain/money';
import { lightNormalize } from '../domain/rules';
import { todayIso } from '../domain/dates';
import type { Cell, Grid, ParsedRow } from './mapping';

/** Un pezzo di testo: x e y in punti, y cresce verso il basso, h è l'altezza del carattere. */
export interface PdfText { s: string; x: number; y: number; w: number; h: number }
export type PdfPage = PdfText[];

/** Saldi scritti nel documento: servono a controllare di aver letto tutti i movimenti. */
export interface StatementInfo { opening: number | null; closing: number | null }
export interface PdfTable extends StatementInfo { grid: Grid; rows: number }

interface Box { x: number; r: number }
interface TextCell extends Box { t: string }
interface Line { page: number; y: number; h: number; items: PdfText[]; cells: TextCell[] }

// --- Importi e date ---------------------------------------------------------------------------------------------------

const NUM = "(?:(?:\\d{1,3}(?:[.' ]\\d{3})+|\\d+),\\d{2}|(?:\\d{1,3}(?:[,' ]\\d{3})+|\\d+)\\.\\d{2})";
const CUR = '(?:€|EUR|EURO|\\$|USD|£|GBP|CHF)';
const SIGN = '[+\\-\\u2212\\u2013]';
const MONEY_SRC = `(?:\\(\\s*${NUM}\\s*\\)|${SIGN}?\\s*${CUR}?\\s*${SIGN}?\\s*${NUM}\\s*${CUR}?\\s*${SIGN}?)`;
const MONEY = new RegExp(`^${MONEY_SRC}$`, 'i');
const MONEY_TAIL = new RegExp(`(?:^|\\s)(${MONEY_SRC})$`, 'i');
const MONEY_LEAD = new RegExp(`^(${MONEY_SRC})\\s+(?=\\S*[A-Za-z])`, 'i');
const MONEY_IN = new RegExp(`(?:^|[\\s:])(${MONEY_SRC})(?=\\s|$)`, 'i');

function moneyCents(t: string): number | null {
  if (!MONEY.test(t.trim())) return null;
  return parseAmount(t.replace(/EURO/gi, 'EUR').replace(/\s/g, ''));
}

const MONTHS: Record<string, number> = {
  gen: 1, feb: 2, mar: 3, apr: 4, mag: 5, giu: 6, lug: 7, ago: 8, set: 9, ott: 10, nov: 11, dic: 12,
  jan: 1, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, dec: 12,
};
const MONTH_NAME = '(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre|january|february|march|april|june|july|august|september|october|november|december|gen|feb|mar|apr|mag|giu|lug|ago|sett?|ott|nov|dic|jan|may|jun|jul|aug|sept?|oct|dec)';
const TIME = '(?:,?\\s+(?:ore\\s+)?\\d{1,2}[:.]\\d{2}(?:[:.]\\d{2})?(?=\\s|$))?';
const END = '(?=\\s|$)';
const DATE_FORMS: [RegExp, (m: RegExpExecArray) => PdfDate][] = [
  [new RegExp(`^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})${END}${TIME}`), (m) => ({ y: +m[1], m: +m[2], d: +m[3] })],
  [new RegExp(`^(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4}|\\d{2})${END}${TIME}`), (m) => ({ y: year(m[3]), m: +m[2], d: +m[1] })],
  [new RegExp(`^(\\d{2}) (\\d{2}) (\\d{4}|\\d{2})${END}`), (m) => ({ y: year(m[3]), m: +m[2], d: +m[1] })],
  [new RegExp(`^(\\d{1,2})[\\s-]${MONTH_NAME}\\.?,?[\\s-](\\d{4}|\\d{2})${END}${TIME}`, 'i'), (m) => ({ y: year(m[3]), m: month(m[2]), d: +m[1] })],
  [new RegExp(`^${MONTH_NAME}\\.? (\\d{1,2}), (\\d{4})${END}${TIME}`, 'i'), (m) => ({ y: +m[3], m: month(m[1]), d: +m[2] })],
  [new RegExp(`^(\\d{1,2})[\\s-]${MONTH_NAME}\\.?${END}`, 'i'), (m) => ({ y: null, m: month(m[2]), d: +m[1] })],
  [new RegExp(`^(\\d{2})[/.-](\\d{2})${END}`), (m) => ({ y: null, m: +m[2], d: +m[1] })],
];
/** Giorno senza anno ("05/12"): l'anno si ricava dal documento. */
interface PdfDate { y: number | null; m: number; d: number }
const year = (s: string) => (s.length === 2 ? 2000 + +s : +s);
const month = (s: string) => MONTHS[s.slice(0, 3).toLowerCase()];

function leadDate(t: string): { date: PdfDate; len: number } | null {
  for (const [re, get] of DATE_FORMS) {
    const m = re.exec(t);
    if (!m) continue;
    const date = get(m);
    if (date.m >= 1 && date.m <= 12 && date.d >= 1 && date.d <= 31 && (date.y == null || (date.y > 1990 && date.y < 2100))) return { date, len: m[0].length };
  }
  return null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** L'ultima data completa del documento (non futura): da lì si ricava l'anno delle date scritte "05/12". */
function referenceDate(lines: Line[]): string {
  const today = todayIso();
  let best = '';
  for (const l of lines) {
    for (const c of l.cells) {
      const words = c.t.split(' ');
      for (let i = 0; i < words.length; i++) {
        const d = leadDate(words.slice(i, i + 3).join(' '))?.date;
        if (!d?.y) continue;
        const iso = `${d.y}-${pad(d.m)}-${pad(d.d)}`;
        if (iso <= today && iso > best) best = iso;
      }
    }
  }
  return best || today;
}

function dateText(d: PdfDate, ref: string): string {
  let y = d.y;
  if (y == null) {
    y = +ref.slice(0, 4);
    if (`${pad(d.m)}-${pad(d.d)}` > ref.slice(5)) y--;
  }
  return `${pad(d.d)}/${pad(d.m)}/${y}`;
}

// --- Righe e celle ----------------------------------------------------------------------------------------------------

const overlap = (a: Box, b: Box) => Math.min(a.r, b.r) - Math.max(a.x, b.x);

function toLines(pages: PdfPage[]): Line[] {
  const out: Line[] = [];
  pages.forEach((page, p) => {
    const items = page.flatMap(splitWide).sort((a, b) => a.y - b.y || a.x - b.x);
    let cur: PdfText[] = [];
    const flush = () => {
      if (!cur.length) return;
      const sorted = [...cur].sort((a, b) => a.x - b.x);
      const h = Math.max(...cur.map((i) => i.h));
      out.push({ page: p, y: cur[0].y, h, items: sorted, cells: toCells(sorted, 0.45) });
      cur = [];
    };
    for (const it of items) {
      if (cur.length && Math.abs(it.y - cur[0].y) > 0.4 * Math.min(it.h, cur[0].h)) flush();
      cur.push(it);
    }
    flush();
  });
  joinWrapped(out);
  return out.filter((l) => l.cells.length);
}

const PART_DATE = new RegExp(`^(\\d{1,2}[-/.]\\d{1,2}[-/.]|\\d{1,2} ${MONTH_NAME}\\.?|${MONTH_NAME}\\.? \\d{1,2},)$`, 'i');

/** Celle strette andate a capo: "12 ott" con "2026" sotto, "-" con l'importo sotto, l'importo con "€" sotto. */
function joinWrapped(lines: Line[]): void {
  lines.forEach((l, i) => {
    for (const c of l.cells) {
      const isDate = PART_DATE.test(c.t);
      const isSign = /^[+\-\u2212\u2013]$/.test(c.t);
      if (!isDate && !isSign && !MONEY.test(c.t)) continue;
      const wanted = isDate ? /^\d{4}$/ : isSign ? MONEY : /^(€|EUR)$/i;
      for (let j = i + 1; j < lines.length && lines[j].page === l.page && lines[j].y - l.y < 1.8 * l.h; j++) {
        const low = lines[j];
        const at = low.cells.findIndex((k) => wanted.test(k.t) && overlap(k, c) > -0.5 * l.h);
        if (at < 0) continue;
        const [k] = low.cells.splice(at, 1);
        c.t += (isDate && !/[-/.]$/.test(c.t) ? ' ' : '') + k.t;
        c.x = Math.min(c.x, k.x);
        c.r = Math.max(c.r, k.r);
        break;
      }
    }
  });
}

/** Un pezzo con più spazi di fila (estratti a larghezza fissa) contiene più colonne: si divide. */
function splitWide(it: PdfText): PdfText[] {
  const text = it.s.replace(/[\u00a0\u202f\u2007]/g, ' ');
  const per = text.length ? it.w / text.length : 0;
  const out: PdfText[] = [];
  for (const m of text.matchAll(/\S+(?: \S+)*/g)) out.push({ ...it, s: m[0], x: it.x + m.index * per, w: m[0].length * per });
  return out;
}

function toCells(items: PdfText[], gap: number): TextCell[] {
  const cells: TextCell[] = [];
  for (const it of items) {
    const last = cells[cells.length - 1];
    const space = last ? it.x - last.r : 0;
    if (last && space < gap * it.h) {
      last.t += (space > 0.12 * it.h ? ' ' : '') + it.s;
      last.r = Math.max(last.r, it.x + it.w);
    } else cells.push({ t: it.s, x: it.x, r: it.x + it.w });
  }
  return cells;
}

/** Divide una cella nel punto `at` del testo, stimando la posizione in proporzione ai caratteri. */
function cut(c: TextCell, at: number): [TextCell, TextCell] {
  const mid = c.x + ((c.r - c.x) * at) / c.t.length;
  const rest = c.t.slice(at);
  return [{ t: c.t.slice(0, at).trim(), x: c.x, r: mid }, { t: rest.trim(), x: mid + ((c.r - c.x) * (rest.length - rest.trimStart().length)) / c.t.length, r: c.r }];
}

/** Stacca le date attaccate all'inizio della riga e unisce il segno (o D/A) scritto in una colonna a parte. */
function refineCells(cells: TextCell[]): TextCell[] {
  const out: TextCell[] = [];
  cells.forEach((c, i) => {
    let rest: TextCell | null = c;
    for (let n = 0; rest && i < 3 && n < 3; n++) {
      const d = leadDate(rest.t);
      if (!d || d.len >= rest.t.length) break;
      const [a, b] = cut(rest, d.len);
      out.push(a);
      rest = b.t ? b : null;
    }
    if (rest) out.push(rest);
  });
  // "€" staccato dall'importo
  for (let i = out.length - 1; i >= 0; i--) {
    if (!/^(€|EUR)$/i.test(out[i].t)) continue;
    const j = out[i + 1] && MONEY.test(out[i + 1].t) ? i + 1 : out[i - 1] && MONEY.test(out[i - 1].t) && out[i].x - out[i - 1].r < 20 ? i - 1 : -1;
    if (j >= 0 && Math.abs(out[j].x - out[i].x) < 80) out.splice(i, 1);
  }
  for (let i = 0; i < out.length; i++) {
    if (!MONEY.test(out[i].t)) continue;
    const prev = out[i - 1];
    const next = out[i + 1];
    if (prev && /^[+\-\u2212\u2013]$/.test(prev.t)) {
      out[i] = { t: prev.t + out[i].t, x: prev.x, r: out[i].r };
      out.splice(--i, 1);
    } else if (next && /^([DAC]|DR|CR|dare|avere|[+\-\u2212\u2013])$/i.test(next.t) && next.x - out[i].r < 40) {
      const out_ = /^(d|-|\u2212|\u2013)/i.test(next.t);
      out[i] = { t: (out_ ? '-' : '') + out[i].t, x: out[i].x, r: out[i].r };
      out.splice(i + 1, 1);
    }
  }
  return out;
}

// --- Intestazione -----------------------------------------------------------------------------------------------------

const DATE_HEAD = /^(data|date|giorno|valuta|completed|booking|value date)\b/;
const MONEY_HEAD = /(\b(import[oi]|amount|ammontare|dare|avere|addebit\w*|accredit\w*|uscit[ae]|entrat[ae]|debit\w*|credit\w*|money (in|out)|paid (in|out)|euro?)\b|€)/;
const HEAD_WORDS = /^((data|date|giorno|valuta|contabile|contab|operazione|operaz|registrazione|esecuzione|descrizione|causale|dettagli|import[oi]|dare|avere|saldo|addebit[oi]|accredit[oi]|entrat[ae]|uscit[ae]|movimento|movimenti|euro?|divisa|in|di|del|della|delle|operazioni|disponibile|progressivo|debit|credit|amount|balance|description|money|paid|out|abi|cod|codice)\b\.?|[€()/.\s-])+$/;

interface Column extends TextCell { type: 'date' | 'money' | 'text'; name: string }

const plain = (l: Line) => l.cells.every((c) => !leadDate(c.t) && !MONEY_IN.test(c.t));
const headCells = (l: Line) => l.cells;

/** Intestazione che comincia alla riga i (anche su due o tre righe di testo), oppure null. */
function headerAt(lines: Line[], i: number): { cols: TextCell[]; from: number; to: number } | null {
  const block: Line[] = [];
  for (let j = i; j < Math.min(lines.length, i + 3); j++) {
    const l = lines[j];
    const prev = block[block.length - 1];
    if (!plain(l) || (prev && (l.page !== prev.page || l.y - prev.y > 2 * l.h))) return null;
    if (l.cells.some((c) => c.t.length > 45)) return null;
    block.push(l);
    const texts = block.flatMap(headCells).map((c) => lightNormalize(c.t));
    if (!texts.some((t) => DATE_HEAD.test(t)) || !texts.some((t) => MONEY_HEAD.test(t))) continue;
    if (texts.length < 2 || !texts.some((t) => MONEY_HEAD.test(t) && !DATE_HEAD.test(t))) continue;
    // righe vicine fatte solo di parole da intestazione ("Data / contabile")
    let from = i;
    let to = j;
    const near = (a: Line | undefined, b: Line) => !!a && a.page === b.page && Math.abs(a.y - b.y) <= 2 * b.h && plain(a) && headCells(a).every((c) => HEAD_WORDS.test(lightNormalize(c.t)));
    while (near(lines[from - 1], lines[from])) from--;
    while (near(lines[to + 1], lines[to])) to++;
    return { cols: mergeHeader(lines.slice(from, to + 1)), from, to };
  }
  return null;
}

function mergeHeader(block: Line[]): TextCell[] {
  const cols: (Box & { parts: { y: number; t: string }[] })[] = [];
  for (const l of [...block].sort((a, b) => headCells(b).length - headCells(a).length)) {
    for (const c of headCells(l)) {
      const over = cols.filter((k) => overlap(k, c) > 0);
      if (over.length > 1) continue; // titolo che copre più colonne ("Movimenti" sopra Dare e Avere)
      if (over.length) {
        over[0].parts.push({ y: l.y, t: c.t });
        over[0].x = Math.min(over[0].x, c.x);
        over[0].r = Math.max(over[0].r, c.r);
      } else cols.push({ x: c.x, r: c.r, parts: [{ y: l.y, t: c.t }] });
    }
  }
  return cols
    .map((k) => ({ x: k.x, r: k.r, t: k.parts.sort((a, b) => a.y - b.y).map((p) => p.t).join(' ') }))
    .sort((a, b) => a.x - b.x);
}

/** Nome standard della colonna, così mapping.ts la riconosce qualunque sia la dicitura della banca. */
function moneyName(label: string): string {
  const t = lightNormalize(label);
  if (/saldo|balance|progressivo/.test(t)) return 'Saldo';
  if (/commission|\bfee\b/.test(t)) return 'Commissione';
  if (/valuta|divisa|original|\bcambio\b/.test(t)) return 'Valuta estera';
  const out = /\bdare\b|addebit|uscit|\bdebit|money out|paid out/.test(t);
  const inn = /\bavere\b|accredit|entrat|\bcredit|money in|paid in/.test(t);
  if (out !== inn) return out ? 'Addebiti' : 'Accrediti';
  return 'Importo';
}

// --- Movimenti --------------------------------------------------------------------------------------------------------

const NOT_A_MOVEMENT = /^(saldo|totale|totali|riporto|a riportare|riepilogo|opening balance|closing balance|total)\b/;
const PAGE_END = /^(pag(ina)?\.?\s*(n\.?\s*)?\d|page \d|segue\b|\d+\s*(\/|di|of)\s*\d+$)/;
const isStop = (l: Line) => { const t = lightNormalize(l.cells.map((c) => c.t).join(' ')); return NOT_A_MOVEMENT.test(t) || PAGE_END.test(t); };

interface Segment { cols: Column[] | null; lines: Line[]; headLines: Line[] }
interface Entry { line: Line; date: PdfDate | null; valueDate: PdfDate | null; money: Map<string, number>; texts: { col: string; t: string; y: number; page: number }[] }

const near = (c: Box, k: Box) => { const o = overlap(c, k); return o > 0 ? -o : Math.max(k.x - c.r, c.x - k.r); };
const nearest = <T extends Box>(c: Box, list: T[]): T | null => list.reduce<T | null>((a, k) => (!a || near(c, k) < near(c, a) ? k : a), null);

function toSegments(lines: Line[]): Segment[] {
  const segs: Segment[] = [{ cols: null, lines: [], headLines: [] }];
  for (let i = 0; i < lines.length; i++) {
    const head = headerAt(lines, i);
    if (!head) {
      segs[segs.length - 1].lines.push(lines[i]);
      continue;
    }
    // le righe già messe da parte che in realtà erano la prima metà dell'intestazione
    const cur = segs[segs.length - 1];
    if (head.from < i) cur.lines.splice(cur.lines.length - (i - head.from));
    const cols = head.cols.map((c): Column => {
      const t = lightNormalize(c.t);
      const type = DATE_HEAD.test(t) || /^(contabile|registrazione|esecuzione)$/.test(t) ? 'date' : MONEY_HEAD.test(t) || /\b(saldo|balance|commissioni?)\b/.test(t) ? 'money' : 'text';
      return { ...c, type, name: type === 'money' ? moneyName(c.t) : c.t };
    });
    // stessa tabella che continua sulla pagina dopo: un solo blocco, così le colonne si riconoscono su più righe
    const same = cur.cols && cur.cols.length === cols.length && cur.cols.every((k, n) => k.t === cols[n].t && Math.abs(k.x - cols[n].x) < 3);
    if (same) cur.headLines.push(lines[head.to]);
    else segs.push({ cols, lines: [], headLines: [lines[head.to]] });
    i = head.to;
  }
  return segs;
}

/** Raggruppa le celle incolonnate: due celle sono nella stessa colonna se si sovrappongono in orizzontale. */
function clusters(cells: Box[]): (Box & { n: number })[] {
  const out: (Box & { n: number })[] = [];
  for (const c of [...cells].sort((a, b) => a.x - b.x)) {
    const last = out[out.length - 1];
    if (last && c.x < last.r) {
      last.r = Math.max(last.r, c.r);
      last.n++;
    } else out.push({ x: c.x, r: c.r, n: 1 });
  }
  return out;
}

function readSegment(seg: Segment): Entry[] {
  const cellsOf = new Map(seg.lines.map((l) => [l, refineCells(l.cells)]));
  const cells = (l: Line) => cellsOf.get(l)!;
  const dateCols = seg.cols?.filter((c) => c.type === 'date') ?? [];

  // 1. la colonna della data: sotto la sua intestazione, o la più a sinistra se l'intestazione non c'è
  const leadCells = seg.lines.flatMap((l) => cells(l).slice(0, 2).filter((c) => leadDate(c.t)));
  const left = clusters(leadCells)[0];
  if (!left) return [];
  const isDateCell = (c: TextCell) => {
    if (!leadDate(c.t) || leadDate(c.t)!.len < c.t.length) return false;
    return seg.cols ? nearest(c, seg.cols)?.type === 'date' : true;
  };
  const rowDates = (l: Line) => {
    const list = cells(l).filter(isDateCell);
    return seg.cols || (list[0] && overlap(list[0], left) > 0) ? list : [];
  };

  // 2. le colonne degli importi
  const moneyLines = seg.lines.filter((l) => !isStop(l));
  const found = clusters(moneyLines.flatMap((l) => cells(l).filter((c) => MONEY.test(c.t) && !isDateCell(c))));
  const most = Math.max(0, ...found.map((k) => k.n));
  const strong = found.filter((k) => k.n >= Math.max(1, most * 0.05));
  const money = nameMoney(seg.cols, strong, moneyLines.map((l) => cells(l)));
  if (!money.length) return [];
  const moneyCol = (c: Box) => money.find((k) => overlap(c, k) > 0) ?? null;
  // importo rimasto attaccato alla descrizione che gli sta accanto
  for (const l of seg.lines) {
    const fixed = cells(l).flatMap((c) => {
      if (MONEY.test(c.t)) return [c];
      const lead = MONEY_LEAD.exec(c.t);
      if (lead) {
        const [a, b] = cut(c, lead[0].length);
        if (money.some((k) => overlap(a, k) > 0.6 * (a.r - a.x))) return [a, b];
      }
      const m = MONEY_TAIL.exec(c.t);
      if (!m) return [c];
      const [a, b] = cut(c, c.t.length - m[1].length);
      return a.t && money.some((k) => Math.abs(k.r - c.r) < 3) ? [a, b] : [c];
    });
    cellsOf.set(l, fixed);
  }

  // 3. testo: le colonne non numeriche dell'intestazione, altrimenti tutto in "Descrizione"
  const textCols = seg.cols?.filter((c) => c.type === 'text') ?? [];
  const textName = (c: Box) => nearest(c, textCols)?.name ?? 'Descrizione';

  const toEntry = (l: Line): Entry => {
    const e: Entry = { line: l, date: null, valueDate: null, money: new Map(), texts: [] };
    const dates = rowDates(l);
    dates.forEach((c, i) => {
      const d = leadDate(c.t)!.date;
      const isValue = dateCols.length > 1 ? /valuta|value/.test(lightNormalize(nearest(c, dateCols)!.t)) : i > 0;
      if (isValue) e.valueDate ??= d;
      else e.date ??= d;
    });
    for (const c of cells(l)) {
      if (dates.includes(c)) continue;
      const k = MONEY.test(c.t) ? moneyCol(c) : null;
      const v = k ? moneyCents(c.t) : null;
      if (k && v != null && !e.money.has(k.name)) e.money.set(k.name, v);
      else e.texts.push({ col: textName(c), t: c.t, y: l.y, page: l.page });
    }
    return e;
  };

  // 4. righe principali (data o importo) e righe di continuazione della descrizione
  const entries: Entry[] = [];
  let loose: Line[] = [];
  let textLeft = Infinity;
  for (const l of seg.lines) if (rowDates(l).length) for (const t of toEntry(l).texts) textLeft = Math.min(textLeft, cells(l).find((c) => c.t === t.t)?.x ?? Infinity);
  if (textLeft === Infinity) textLeft = Math.max(left.r, textCols[0]?.x ?? 0) - 40;
  const moves = (e: Entry) => [...e.money.keys()].some((k) => k !== 'Saldo');
  const first = seg.lines.find((l) => rowDates(l).length);
  const head = seg.headLines[0];
  // descrizione su più righe con data e importo a metà altezza: la prima riga sta sopra la data
  const centered = !!head && !!first && seg.lines.some((l) => l.page === first.page && l.y > head.y && l.y < first.y && first.y - l.y < 2 * first.h && !isStop(l) && cells(l).every((c) => c.x >= textLeft - 3 && !MONEY.test(c.t)));

  const attach = (target: Entry | undefined, list: Line[]) => {
    if (target) for (const l of list) target.texts.push(...toEntry(l).texts);
  };
  const settle = (next: Entry | null) => {
    const prev = entries[entries.length - 1];
    if (!loose.length) return;
    const { before, after } = splitLoose(prev?.line, loose, next?.line, centered);
    attach(prev, before);
    if (next) {
      const own = next.texts;
      next.texts = [];
      attach(next, after);
      next.texts.push(...own);
    }
    loose = [];
  };
  let stopped = false;
  let page = -1;
  for (const l of seg.lines) {
    const e = toEntry(l);
    const prev = entries[entries.length - 1];
    if (l.page !== page) stopped = false;
    page = l.page;
    if (e.date || e.valueDate) {
      stopped = false;
      settle(e);
      entries.push(e);
    } else if (isStop(l)) {
      settle(null);
      stopped = true;
    } else if (stopped) {
      continue; // note dopo i totali
    } else if (prev && moves(e) && !moves(prev)) {
      // data su una riga e importo su quella sotto
      settle(null);
      prev.money = new Map([...prev.money, ...e.money]);
      prev.texts.push(...e.texts);
      prev.line = { ...l };
    } else if (prev && moves(e) && e.texts.length) {
      // più movimenti sotto la stessa data
      e.date = prev.date;
      e.valueDate = prev.valueDate;
      settle(e);
      entries.push(e);
    } else if (!moves(e) && e.texts.length && cells(l)[0].x >= textLeft - 3) {
      // sulla pagina dopo, senza intestazione ripetuta, il testo in alto è la testata del documento
      if (!prev || l.page === prev.line.page || centered || seg.headLines.some((x) => x.page === l.page && x.y < l.y)) loose.push(l);
    }
  }
  settle(null);
  // le righe con la data ma senza un importo leggibile restano: l'anteprima dice che non sono state importate
  return entries.filter((e) => e.money.size > 0 || (seg.cols && e.texts.length > 0));
}

/** A chi appartengono le righe di testo tra due movimenti: a quello sopra, salvo che siano attaccate a quello sotto. */
function splitLoose(prev: Line | undefined, loose: Line[], next: Line | undefined, centered: boolean): { before: Line[]; after: Line[] } {
  const chain = [prev, ...loose, next];
  const gaps = chain.slice(1).map((l, i) => { const a = chain[i]; return a && l && a.page === l.page ? l.y - a.y : Infinity; });
  const h = loose[0].h;
  if (!centered) {
    // la descrizione continua finché le righe restano vicine
    let n = 0;
    while (n < loose.length && (gaps[n] <= 2.2 * h || gaps[n] === Infinity)) n++; // Infinity: cambio di pagina
    return { before: loose.slice(0, n), after: [] };
  }
  const inner = gaps.filter((g) => g !== Infinity);
  const max = Math.max(...gaps);
  const at = max > 1.2 * Math.min(...inner) ? gaps.lastIndexOf(max) : Math.floor(loose.length / 2);
  return { before: loose.slice(0, at), after: loose.slice(at) };
}

/** Dà un nome a ogni colonna di importi: dall'intestazione se c'è, altrimenti da come sono riempite. */
function nameMoney(cols: Column[] | null, found: (Box & { n: number })[], lines: TextCell[][]): (Box & { name: string })[] {
  const heads = cols?.filter((c) => c.type === 'money') ?? [];
  if (heads.length) {
    if (heads.length === found.length) return found.map((k, i) => ({ x: k.x, r: k.r, name: heads[i].name }));
    const dist = (k: Box, c: Box) => Math.min(Math.abs(k.r - c.r), Math.abs((k.x + k.r) / 2 - (c.x + c.r) / 2), Math.abs(k.x - c.x));
    const pairs = found.flatMap((k) => heads.map((c) => ({ k, c, d: dist(k, c) }))).sort((a, b) => a.d - b.d);
    const out: (Box & { name: string })[] = [];
    const used = new Set<unknown>();
    for (const { k, c } of pairs) {
      if (used.has(k) || used.has(c)) continue;
      used.add(k).add(c);
      out.push({ x: k.x, r: k.r, name: c.name });
    }
    return out;
  }
  const last = found.filter((k) => k.n >= Math.max(...found.map((f) => f.n)) * 0.1).slice(-3);
  const both = (a: Box, b: Box) => lines.filter((l) => [a, b].every((k) => l.some((c) => MONEY.test(c.t) && overlap(c, k) > 0))).length;
  const names =
    last.length === 3 ? ['Addebiti', 'Accrediti', 'Saldo']
    : last.length === 2 ? (both(last[0], last[1]) > Math.min(last[0].n, last[1].n) / 2 ? ['Importo', 'Saldo'] : ['Addebiti', 'Accrediti'])
    : ['Importo'];
  return last.map((k, i) => ({ x: k.x, r: k.r, name: names[i] }));
}

// --- Saldi e risultato ------------------------------------------------------------------------------------------------

const OPENING = /\b(saldo\s+(contabile\s+|liquido\s+)?(iniziale|precedente|di apertura|di partenza)|opening balance)\b/i;
const CLOSING = /\b(saldo\s+(contabile\s+|liquido\s+)?(finale|di chiusura)|nuovo saldo|closing balance)\b/i;
const SALDO_AL = /\bsaldo\s+(contabile\s+|liquido\s+)?al\s+/i;

/** Importo scritto accanto (o sotto) a un'etichetta come "Saldo finale". */
function labelled(lines: Line[], label: RegExp): { cents: number }[] {
  const out: { cents: number }[] = [];
  lines.forEach((l, i) => {
    l.cells.forEach((c, n) => {
      const m = label.exec(c.t);
      if (!m) return;
      const after = MONEY_IN.exec(c.t.slice(m.index + m[0].length));
      const right = refineCells(l.cells.slice(n + 1)).find((k) => MONEY.test(k.t));
      const below = lines.slice(i + 1, i + 4).filter((b) => b.page === l.page).flatMap((b) => refineCells(b.cells)).find((k) => MONEY.test(k.t) && overlap(k, c) > 0);
      const v = after ? moneyCents(after[1]) : right ? moneyCents(right.t) : below ? moneyCents(below.t) : null;
      if (v != null) out.push({ cents: v });
    });
  });
  return out;
}

const amountOf = (e: Entry) => (e.money.has('Importo') ? e.money.get('Importo')! : Math.abs(e.money.get('Accrediti') ?? 0) - Math.abs(e.money.get('Addebiti') ?? 0));
const entryText = (e: Entry) => lightNormalize(e.texts.map((t) => t.t).join(' '));

const OUTFLOW = /\b(pagamento|pos|addebito|prelievo|acquisto|commissioni?|canone|bolli?|imposta|disposto)\b/;

/** Importi scritti senza segno ma con il saldo accanto: il segno si ricava da come cambia il saldo. */
function signsFromBalance(list: Entry[], opening: number | null): void {
  if (list.length < 2 || list.some((e) => !e.money.has('Importo') || !e.money.has('Saldo') || e.money.get('Importo')! < 0)) return;
  const amt = (e: Entry) => e.money.get('Importo')!;
  const bal = (e: Entry) => e.money.get('Saldo')!;
  for (const order of [list, [...list].reverse()]) {
    const signs = order.map((e, i) => (i === 0 ? 0 : Math.abs(bal(e) - bal(order[i - 1])) === amt(e) ? Math.sign(bal(e) - bal(order[i - 1])) : 0));
    if (signs.slice(1).filter((s) => s !== 0).length < (order.length - 1) * 0.9) continue;
    // del primo non si vede il saldo precedente: vale il saldo iniziale, altrimenti la descrizione
    const before = bal(order[0]) + amt(order[0]);
    signs[0] = opening != null ? (opening === before ? -1 : 1) : OUTFLOW.test(entryText(order[0])) ? -1 : 1;
    order.forEach((e, i) => { if (signs[i] < 0) e.money.set('Importo', -amt(e)); });
    return;
  }
}

/** Ricostruisce la tabella dei movimenti. null se nel documento non c'è una tabella con date e importi. */
export function pdfToTable(pages: PdfPage[]): PdfTable | null {
  const lines = toLines(pages);
  const segs = toSegments(lines);
  const withHead = segs.filter((s) => s.cols);
  let all = withHead.flatMap(readSegment);
  if (!all.some((e) => e.money.size)) all = readSegment({ cols: null, lines, headLines: [] });

  // le righe "Saldo iniziale" e "Totale" stanno nella tabella ma non sono movimenti
  const amounts = (e: Entry) => ['Importo', 'Addebiti', 'Accrediti'].some((k) => e.money.has(k));
  const summary = all.filter((e) => NOT_A_MOVEMENT.test(entryText(e)) || (e.money.size > 0 && !amounts(e)));
  const list = all.filter((e) => !summary.includes(e));
  if (!list.some(amounts)) return null;

  // la riga "Saldo iniziale" dentro la tabella vale più dell'etichetta: in Dare il saldo è negativo
  const inTable = (re: RegExp) => summary.filter((e) => re.test(entryText(e))).map((e) => e.money.get('Saldo') ?? amountOf(e));
  const pick = (re: RegExp, last: boolean) => {
    const rows = inTable(re);
    const found = rows.length ? rows : labelled(lines, re).map((x) => x.cents);
    return (last ? found[found.length - 1] : found[0]) ?? null;
  };
  let opening = pick(OPENING, false);
  let closing = pick(CLOSING, true);
  if (opening == null && closing == null) {
    const dated = labelled(lines, SALDO_AL);
    if (dated.length === 2) [opening, closing] = dated.map((x) => x.cents);
  }
  signsFromBalance(list.filter(amounts), opening);

  const ref = referenceDate(lines);
  const has = (k: string) => list.some((e) => e.money.has(k));
  const textCols = [...new Set(list.flatMap((e) => e.texts.map((t) => t.col)))];
  const order = segs.flatMap((s) => s.cols ?? []).filter((c) => c.type === 'text').map((c) => c.name);
  textCols.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const moneyCols = ['Addebiti', 'Accrediti', 'Importo', 'Commissione', 'Valuta estera', 'Saldo'].filter(has);
  const valueDates = list.some((e) => e.date && e.valueDate);
  const texts = (e: Entry, col: string) => e.texts.filter((t) => t.col === col).map((t) => t.t).join(' ').replace(/\s+/g, ' ').trim();
  const labels = textLabels(textCols, (c) => list.reduce((n, e) => n + texts(e, c).length, 0));

  const grid: Grid = [];
  const total = list.reduce((s, e) => s + amountOf(e) - Math.abs(e.money.get('Commissione') ?? 0), 0);
  // il saldo del documento vale per il conto solo se i movimenti letti lo spiegano per intero
  if (opening != null && closing != null && opening + total === closing) grid.push([`Saldo finale: ${plainAmount(closing)}`]);
  grid.push(['Data', ...(valueDates ? ['Data valuta'] : []), ...labels, ...moneyCols]);
  for (const e of list) {
    const d = e.date ?? e.valueDate;
    grid.push([
      d ? dateText(d, ref) : null,
      ...(valueDates ? [e.valueDate ? dateText(e.valueDate, ref) : null] : []),
      ...textCols.map((c): Cell => texts(e, c) || null),
      ...moneyCols.map((k): Cell => (e.money.has(k) ? plainAmount(e.money.get(k)!) : null)),
    ]);
  }
  return { grid, rows: list.filter(amounts).length, opening, closing };
}

function textLabels(cols: string[], weight: (c: string) => number): string[] {
  const known = (c: string) => /^(descrizione|causale|description|dettagli|operazione|transaction)\b/.test(lightNormalize(c));
  if (!cols.length || cols.some(known)) return cols;
  const main = cols.reduce((a, c) => (weight(c) > weight(a) ? c : a));
  return cols.map((c) => (c === main ? 'Descrizione' : c));
}

const plainAmount = (cents: number) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)},${pad(Math.abs(cents) % 100)}`;

/** Saldo iniziale + movimenti = saldo finale? null se il documento non riporta tutti e due i saldi. */
export function statementCheck(info: StatementInfo, rows: Pick<ParsedRow, 'amount_cents'>[]): { ok: boolean; diff: number } | null {
  if (info.opening == null || info.closing == null) return null;
  const diff = info.closing - info.opening - rows.reduce((s, r) => s + r.amount_cents, 0);
  return { ok: diff === 0, diff };
}
