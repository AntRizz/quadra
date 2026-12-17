// Esportazione dei dati in CSV, Excel (XLSX), JSON e PDF.
// Sono copie leggibili, NON cifrate: per riportare i dati in Quadra si usa il backup (.finbak).
// I formati tabellari (CSV, XLSX, PDF) hanno le stesse tabelle; il JSON contiene tutto l'archivio.
import type { Db } from '../db/database';
import { listAccounts } from './repo';
import { agenda, listGoals, loansWithStatus } from './planRepo';
import { addDays, todayIso } from './dates';
import { makeZip } from './zip';

export type ColKind = 'text' | 'date' | 'eur' | 'num';
export interface Column { title: string; kind: ColKind; width?: number }
export type Cell = string | number | null;
export interface Sheet { name: string; columns: Column[]; rows: Cell[][] }

export interface Period { from: string | null; to: string | null; label: string }

export function periods(today = todayIso()): { key: string; period: Period }[] {
  const y = Number(today.slice(0, 4));
  return [
    { key: 'tutto', period: { from: null, to: null, label: 'Tutti i movimenti' } },
    { key: 'anno', period: { from: `${y}-01-01`, to: `${y}-12-31`, label: `Anno ${y}` } },
    { key: 'scorso', period: { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label: `Anno ${y - 1}` } },
    { key: '12mesi', period: { from: addDays(today, -365), to: today, label: 'Ultimi 12 mesi' } },
  ];
}

const KIND_LABEL: Record<string, string> = {
  conto: 'Conto corrente', carta: 'Carta di credito', prepagata: 'Prepagata', contanti: 'Contanti', risparmio: 'Risparmio',
  investimenti: 'Investimenti', pagamenti: 'App di pagamento', buoni: 'Buoni', previdenza: 'Previdenza',
};

const C = (title: string, kind: ColKind = 'text', width?: number): Column => ({ title, kind, width });

/** Le tabelle da esportare. I movimenti seguono il periodo scelto; conti, finanziamenti e obiettivi sono la situazione di oggi. */
/** Con `accounts` (conti scelti): solo i loro movimenti, saldi, finanziamenti e scadenze. */
export function exportSheets(db: Db, period: Period, today = todayIso(), accounts?: number[] | null): Sheet[] {
  const sel = accounts?.length ? new Set(accounts) : null;
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (sel) { where.push(`t.account_id IN (${[...sel].map(() => '?').join(',')})`); params.push(...sel); }
  if (period.from) { where.push('t.date >= ?'); params.push(period.from); }
  if (period.to) { where.push('t.date <= ?'); params.push(period.to); }
  const tx = db.all<{ date: string; account: string; description: string; amount_cents: number; category: string | null; is_transfer: number; notes: string | null; tags: string | null }>(
    `SELECT t.date, a.name AS account, t.description, t.amount_cents,
            CASE WHEN c.id IS NULL THEN NULL WHEN p.id IS NULL THEN c.name ELSE p.name || ' > ' || c.name END AS category,
            t.is_transfer, t.notes,
            (SELECT group_concat(g.name, ', ') FROM tx_tags x JOIN tags g ON g.id = x.tag_id WHERE x.tx_id = t.id) AS tags
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN categories p ON p.id = c.parent_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY t.date, t.id`,
    params,
  );
  const sheets: Sheet[] = [
    {
      name: 'Movimenti',
      columns: [C('Data', 'date', 11), C('Conto', 'text', 18), C('Descrizione', 'text', 40), C('Importo', 'eur', 13), C('Categoria', 'text', 26), C('Giroconto'), C('Etichette', 'text', 16), C('Note', 'text', 30)],
      rows: tx.map((r) => [r.date, r.account, r.description, r.amount_cents, r.category ?? '', r.is_transfer ? 'sì' : '', r.tags ?? '', r.notes ?? '']),
    },
  ];

  const accs = listAccounts(db, true).filter((a) => !sel || sel.has(a.id));
  sheets.push({
    name: 'Conti',
    columns: [C('Conto', 'text', 22), C('Tipo', 'text', 16), C('Banca', 'text', 18), C('Valuta'), C('Saldo', 'eur', 14), C('Archiviato'), C('Note', 'text', 30)],
    rows: accs.map((a) => [a.name, KIND_LABEL[a.kind] ?? a.kind, a.institution ?? '', a.currency, a.balance_cents, a.archived ? 'sì' : '', a.note ?? '']),
  });

  const loans = loansWithStatus(db, today).filter((l) => !sel || (l.account_id != null && sel.has(l.account_id)));
  if (loans.length) {
    sheets.push({
      name: 'Finanziamenti',
      columns: [C('Nome', 'text', 22), C('Banca', 'text', 18), C('Importo iniziale', 'eur', 15), C('TAN %', 'num'), C('Prima rata', 'date', 11), C('Ultima rata', 'date', 11), C('Prossima rata', 'date', 11), C('Rata', 'eur', 12), C('Debito residuo', 'eur', 15), C('Interessi ancora da pagare', 'eur', 15)],
      rows: loans.map((l) => [l.name, l.lender ?? '', l.principal_cents, l.annual_rate, l.first_date, l.status.last_date, l.status.next?.date ?? '', l.status.next?.payment_cents ?? null, l.status.residual_cents, l.status.remaining_interest_cents]),
    });
  }

  const due = agenda(db, today, addDays(today, 365)).filter((d) => !sel || (d.account_id != null && sel.has(d.account_id)));
  if (due.length) {
    sheets.push({
      name: 'Scadenze',
      columns: [C('Data', 'date', 11), C('Cosa', 'text', 40), C('Tipo', 'text', 12), C('Importo', 'eur', 13), C('Stima'), C('Ambito')],
      rows: due.map((d) => [d.date, d.title, d.source, d.amount_cents, d.estimated ? 'sì' : '', d.scope]),
    });
  }

  const goals = listGoals(db);
  if (goals.length) {
    sheets.push({
      name: 'Obiettivi',
      columns: [C('Obiettivo', 'text', 24), C('Traguardo', 'eur', 14), C('Messo da parte', 'eur', 14), C('Entro il', 'date', 11), C('Ambito')],
      rows: goals.map((g) => [g.name, g.target_cents, g.saved_cents, g.target_date ?? '', g.scope]),
    });
  }
  return sheets;
}

/** Un testo che inizia con = + - @ in Excel diventerebbe una formula: si mette un apostrofo davanti. */
function safeText(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

const eurPlain = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

/** CSV all'italiana: separatore ";" e virgola decimale (Excel in italiano lo apre senza domande), con BOM per gli accenti. */
export function sheetToCsv(s: Sheet): string {
  const esc = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [s.columns.map((c) => esc(c.title)).join(';')];
  for (const r of s.rows) {
    lines.push(r.map((v, i) => {
      if (v == null || v === '') return '';
      const k = s.columns[i]?.kind;
      if (typeof v === 'number') return k === 'eur' ? eurPlain(v) : String(v).replace('.', ',');
      return esc(safeText(v));
    }).join(';'));
  }
  return '﻿' + lines.join('\r\n');
}

/** Più tabelle in CSV: un file per tabella, in uno ZIP. */
export function sheetsToCsvZip(sheets: Sheet[], date = new Date()): Uint8Array {
  return makeZip(sheets.map((s) => ({ name: `${s.name.toLowerCase()}.csv`, data: sheetToCsv(s) })), date);
}

// ---------- Excel (XLSX) ----------
// File Office Open XML minimo, scritto a mano: un foglio per tabella, importi come numeri con formato euro,
// date come date vere. Si apre in Excel, Fogli Google, Numbers e LibreOffice.

const xmlEsc = (v: string) =>
  v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function colName(i: number): string {
  let s = '';
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

/** Giorni dal 30/12/1899, come conta Excel. */
function excelDate(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000);
}

function sheetXml(s: Sheet): string {
  const cols = s.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 12}" customWidth="1"/>`).join('');
  const head = `<row r="1">${s.columns.map((c, i) => `<c r="${colName(i)}1" t="inlineStr" s="1"><is><t>${xmlEsc(c.title)}</t></is></c>`).join('')}</row>`;
  const body = s.rows.map((r, ri) => {
    const n = ri + 2;
    const cells = r.map((v, ci) => {
      const ref = `${colName(ci)}${n}`;
      const k = s.columns[ci]?.kind;
      if (v == null || v === '') return '';
      if (k === 'eur' && typeof v === 'number') return `<c r="${ref}" s="2"><v>${(v / 100).toFixed(2)}</v></c>`;
      if (k === 'date' && typeof v === 'string') {
        const d = excelDate(v);
        if (d != null) return `<c r="${ref}" s="3"><v>${d}</v></c>`;
      }
      if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    }).join('');
    return `<row r="${n}">${cells}</row>`;
  }).join('');
  const last = `${colName(Math.max(0, s.columns.length - 1))}${s.rows.length + 1}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${head}${body}</sheetData>${s.rows.length ? `<autoFilter ref="A1:${last}"/>` : ''}</worksheet>`;
}

export function sheetsToXlsx(sheets: Sheet[], date = new Date()): Uint8Array {
  const names = sheets.map((s) => s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;;\\-#,##0.00\\ &quot;€&quot;"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const files = [
    {
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    },
    {
      name: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: 'xl/styles.xml', data: styles },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ];
  return makeZip(files, date);
}

// ---------- JSON ----------

/** Dati interni che non escono mai (codice di recupero del PIN, prove dell'abbonamento, chiavi). */
const SECRET_META = /recovery|pin|key|token|secret|billing|trial|purchase/i;

/**
 * Tutto l'archivio in JSON, tabella per tabella, per portare i dati altrove (diritto alla portabilità, GDPR art. 20).
 * Le foto degli scontrini non sono incluse (ne resta il numero); i segreti dell'app neppure.
 */
export function exportJson(db: Db, appVersion: string, now = new Date()): string {
  const tables = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((t) => t.name);
  const out: Record<string, unknown> = {
    formato: 'Quadra, esportazione dati',
    versione_app: appVersion,
    creato_il: now.toISOString(),
    nota: 'Importi in centesimi di euro (es. -1250 = -12,50 €). Per riportare i dati in Quadra usa il file di backup, non questo.',
  };
  const data: Record<string, unknown[]> = {};
  for (const t of tables) {
    if (t === 'meta') {
      data.meta = db.all<{ key: string; value: string }>('SELECT key, value FROM meta ORDER BY key').filter((m) => !SECRET_META.test(m.key));
      continue;
    }
    const rows = db.all<Record<string, unknown>>(`SELECT * FROM "${t.replace(/"/g, '')}"`);
    data[t] = rows.map((r) => {
      const o: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) o[k] = v instanceof Uint8Array ? `(file di ${v.length} byte, non incluso)` : v;
      return o;
    });
  }
  out.tabelle = data;
  return JSON.stringify(out, null, 2);
}

/** Totali del periodo per la prima pagina del PDF (giroconti esclusi). */
export function periodTotals(s: Sheet): { income: number; expense: number; count: number } {
  let income = 0;
  let expense = 0;
  for (const r of s.rows) {
    if (r[5] === 'sì') continue;
    const v = Number(r[3]) || 0;
    if (v > 0) income += v;
    else expense += v;
  }
  return { income, expense, count: s.rows.length };
}
