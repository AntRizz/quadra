// Formati standard di estratto conto: non serve scegliere le colonne.
// - CAMT.053 (ISO 20022, XML): lo standard europeo SEPA, offerto da molte banche italiane in home banking.
// - OFX/QFX (Open Financial Exchange, versioni 1 SGML e 2 XML).
// - QIF (Quicken Interchange Format).
import { parseAmount } from '../domain/money';
import { parseDate } from '../domain/dates';
import { lightNormalize } from '../domain/rules';
import type { ParsedRow } from './mapping';

export interface StructuredResult {
  format: 'CAMT.053' | 'OFX' | 'QIF';
  rows: ParsedRow[];
  skipped: { row: number; reason: string }[];
  endBalance: { date: string; balance_cents: number } | null;
  currency: string | null;
}

/** Riconosce il formato dal contenuto, non dal nome del file. */
export function detectStructured(text: string): StructuredResult['format'] | null {
  const head = text.slice(0, 4000);
  if (/<(?:\w+:)?BkToCstmrStmt\b/.test(text) || /camt\.05[234]/.test(head)) return 'CAMT.053';
  if (/OFXHEADER|<OFX>/i.test(head)) return 'OFX';
  if (/^\s*!Type:/im.test(head)) return 'QIF';
  return null;
}

export function parseStructured(text: string): StructuredResult | null {
  const f = detectStructured(text);
  if (f === 'CAMT.053') return parseCamt(text);
  if (f === 'OFX') return parseOfx(text);
  if (f === 'QIF') return parseQif(text);
  return null;
}

function finish(format: StructuredResult['format'], raw: { date: string; amount: number; description: string; currency: string | null }[], skipped: StructuredResult['skipped'], endBalance: StructuredResult['endBalance'], currency: string | null): StructuredResult {
  const seen = new Map<string, number>();
  const rows: ParsedRow[] = raw.map((r, i) => {
    const base = `${r.date}|${r.amount}|${lightNormalize(r.description)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { date: r.date, amount_cents: r.amount, description: r.description, currency: r.currency, import_hash: `${base}|${n}`, sourceRow: i + 1 };
  });
  return { format, rows, skipped, endBalance, currency };
}

const unescapeXml = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/&amp;/g, '&').trim();

/** Contenuto del primo elemento con quel percorso (es. "BookgDt/Dt"), ignorando i prefissi di namespace. */
function xml(block: string, path: string): string | null {
  let cur = block;
  for (const name of path.split('/')) {
    const m = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(cur);
    if (!m) return null;
    cur = m[1];
  }
  return unescapeXml(cur);
}
function xmlAll(block: string, name: string): string[] {
  const re = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g');
  return [...block.matchAll(re)].map((m) => m[1]);
}
function xmlAttr(block: string, name: string, attr: string): string | null {
  const m = new RegExp(`<(?:\\w+:)?${name}\\s[^>]*${attr}="([^"]*)"`).exec(block);
  return m ? m[1] : null;
}

function parseCamt(text: string): StructuredResult {
  const raw: { date: string; amount: number; description: string; currency: string | null }[] = [];
  const skipped: StructuredResult['skipped'] = [];
  let endBalance: StructuredResult['endBalance'] = null;
  let currency: string | null = null;
  for (const stmt of xmlAll(text, 'Stmt')) {
    currency = xml(stmt, 'Acct/Ccy') ?? currency;
    for (const bal of xmlAll(stmt, 'Bal')) {
      const code = xml(bal, 'Tp/CdOrPrtry/Cd');
      if (code !== 'CLBD') continue;
      const amt = parseAmount(xml(bal, 'Amt') ?? '');
      // <Dt><Dt>…</Dt></Dt>: stesso nome annidato, quindi si prende il primo elemento foglia.
      const leaf = /<(?:\w+:)?(?:Dt|DtTm)>([^<]+)</.exec(bal);
      const date = parseDate((leaf?.[1] ?? '').trim().slice(0, 10));
      if (amt != null && date) endBalance = { date, balance_cents: xml(bal, 'CdtDbtInd') === 'DBIT' ? -Math.abs(amt) : Math.abs(amt) };
    }
    xmlAll(stmt, 'Ntry').forEach((e, i) => {
      const status = xml(e, 'Sts/Cd') ?? xml(e, 'Sts');
      if (status && !/BOOK/i.test(status)) return skipped.push({ row: i + 1, reason: `stato "${status}"` });
      const amt = parseAmount(xml(e, 'Amt') ?? '');
      const date = parseDate((xml(e, 'BookgDt/Dt') ?? xml(e, 'BookgDt/DtTm') ?? xml(e, 'ValDt/Dt') ?? '').slice(0, 10));
      if (amt == null || !date) return skipped.push({ row: i + 1, reason: 'data o importo mancanti' });
      const debit = xml(e, 'CdtDbtInd') === 'DBIT';
      const party = debit ? xml(e, 'RltdPties/Cdtr/Nm') ?? xml(e, 'RltdPties/Cdtr/Pty/Nm') : xml(e, 'RltdPties/Dbtr/Nm') ?? xml(e, 'RltdPties/Dbtr/Pty/Nm');
      const info = xmlAll(e, 'Ustrd').map(unescapeXml).join(' ') || xml(e, 'AddtlNtryInf') || xml(e, 'AddtlTxInf') || '';
      raw.push({
        date,
        amount: debit ? -Math.abs(amt) : Math.abs(amt),
        description: [party, info].filter(Boolean).join(' · ').replace(/\s+/g, ' ').slice(0, 300),
        currency: xmlAttr(e, 'Amt', 'Ccy') ?? currency,
      });
    });
  }
  return finish('CAMT.053', raw, skipped, endBalance, currency);
}

/** OFX 1 (SGML, tag non chiusi) e OFX 2 (XML). */
function ofxTag(block: string, name: string): string | null {
  const m = new RegExp(`<${name}>([^<\\r\\n]*)`, 'i').exec(block);
  return m ? unescapeXml(m[1]) : null;
}
const ofxDate = (s: string | null) => (s && /^\d{8}/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);

function parseOfx(text: string): StructuredResult {
  const raw: { date: string; amount: number; description: string; currency: string | null }[] = [];
  const skipped: StructuredResult['skipped'] = [];
  const currency = ofxTag(text, 'CURDEF');
  const blocks = text.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>/i)[0]);
  blocks.forEach((b, i) => {
    const date = ofxDate(ofxTag(b, 'DTPOSTED'));
    const amt = parseAmount((ofxTag(b, 'TRNAMT') ?? '').replace(',', '.'));
    if (!date || amt == null) return skipped.push({ row: i + 1, reason: 'data o importo mancanti' });
    const desc = [ofxTag(b, 'NAME'), ofxTag(b, 'MEMO')].filter((x, k, a) => x && a.indexOf(x) === k).join(' · ');
    raw.push({ date, amount: amt, description: desc, currency });
  });
  let endBalance: StructuredResult['endBalance'] = null;
  const ledger = /<LEDGERBAL>([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL>|$)/i.exec(text);
  if (ledger) {
    const amt = parseAmount((ofxTag(ledger[1], 'BALAMT') ?? '').replace(',', '.'));
    const date = ofxDate(ofxTag(ledger[1], 'DTASOF'));
    if (amt != null && date) endBalance = { date, balance_cents: amt };
  }
  return finish('OFX', raw, skipped, endBalance, currency);
}

function parseQif(text: string): StructuredResult {
  const raw: { date: string; amount: number; description: string; currency: string | null }[] = [];
  const skipped: StructuredResult['skipped'] = [];
  const records = text.split(/^\^\s*$/m);
  records.forEach((rec, i) => {
    const lines = rec.split(/\r?\n/).filter((l) => l && !l.startsWith('!'));
    if (!lines.length) return;
    const get = (c: string) => lines.find((l) => l[0] === c)?.slice(1).trim() ?? null;
    const d = get('D');
    const date = d ? parseDate(d.replace(/'/g, '/').replace(/\s/g, ''), 'dmy') : null;
    const amt = parseAmount(get('T') ?? get('U') ?? '');
    if (!date || amt == null) return skipped.push({ row: i + 1, reason: 'data o importo mancanti' });
    raw.push({ date, amount: amt, description: [get('P'), get('M')].filter(Boolean).join(' · '), currency: null });
  });
  return finish('QIF', raw, skipped, null, null);
}
