// Lettura delle fatture elettroniche (formato FatturaPA dello SdI): file .xml, .xml.p7m firmati e .zip con più fatture.
// Tutto avviene sul dispositivo: nessun invio a servizi esterni.

// ---------- XML minimo ----------
// Le fatture hanno una struttura semplice: basta un parser che legga tag, testo e annidamento,
// ignorando attributi, commenti e prefissi dei namespace (p:, ns2:…).

export interface XNode {
  tag: string;
  children: XNode[];
  text: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? m;
  });
}

export function parseXml(src: string): XNode {
  const root: XNode = { tag: '#root', children: [], text: '' };
  const stack: XNode[] = [root];
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i) stack[stack.length - 1].text += decodeEntities(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) { i = src.indexOf('-->', lt) + 3; if (i < 3) break; continue; }
    if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt);
      stack[stack.length - 1].text += src.slice(lt + 9, end < 0 ? src.length : end);
      i = end < 0 ? src.length : end + 3;
      continue;
    }
    if (src[lt + 1] === '?' || src[lt + 1] === '!') { i = src.indexOf('>', lt) + 1; if (i <= 0) break; continue; }
    const gt = src.indexOf('>', lt);
    if (gt < 0) break;
    const body = src.slice(lt + 1, gt);
    i = gt + 1;
    if (body[0] === '/') {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const selfClose = body.endsWith('/');
    const name = body.replace(/\/$/, '').trim().split(/\s/)[0];
    const node: XNode = { tag: name.includes(':') ? name.split(':').pop()! : name, children: [], text: '' };
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

/** Primo nodo che segue il percorso (es. 'DatiGenerali/DatiGeneraliDocumento/Numero'). */
export function xq(n: XNode | undefined, path: string): XNode | undefined {
  let cur = n;
  for (const p of path.split('/')) {
    if (!cur) return undefined;
    cur = cur.children.find((c) => c.tag === p);
  }
  return cur;
}
/** Tutti i nodi che seguono il percorso (l'ultimo tratto può ripetersi). */
export function xqa(n: XNode | undefined, path: string): XNode[] {
  const parts = path.split('/');
  const last = parts.pop()!;
  const parent = parts.length ? xq(n, parts.join('/')) : n;
  return parent ? parent.children.filter((c) => c.tag === last) : [];
}
const txt = (n: XNode | undefined, path: string) => xq(n, path)?.text.trim() || '';
function findDeep(n: XNode, tag: string): XNode | undefined {
  if (n.tag === tag) return n;
  for (const c of n.children) {
    const f = findDeep(c, tag);
    if (f) return f;
  }
  return undefined;
}

// ---------- Fattura ----------

export interface VatLine {
  rate: number; // 22, 10, 4, 0…
  nature: string | null; // N1…N7 per operazioni senza IVA
  taxable_cents: number;
  vat_cents: number;
  esigibilita: string | null; // I immediata, D differita, S scissione dei pagamenti
}

export interface Party {
  name: string;
  vat: string | null; // partita IVA senza prefisso paese
  country: string | null;
  cf: string | null;
}

export interface ParsedInvoice {
  doc_type: string; // TD01 fattura, TD04 nota di credito…
  number: string;
  date: string;
  currency: string;
  seller: Party;
  buyer: Party;
  lines: VatLine[];
  taxable_cents: number;
  vat_cents: number;
  total_cents: number;
  withholding_cents: number;
  stamp_cents: number;
  due_dates: { date: string; cents: number }[];
  description: string;
}

const cents = (s: string) => {
  const v = Number(s.replace(',', '.'));
  return Number.isFinite(v) ? Math.round(v * 100) : 0;
};

function party(n: XNode | undefined): Party {
  const a = xq(n, 'DatiAnagrafici');
  const name = txt(a, 'Anagrafica/Denominazione') || [txt(a, 'Anagrafica/Nome'), txt(a, 'Anagrafica/Cognome')].filter(Boolean).join(' ');
  return {
    name: name || 'Senza nome',
    vat: txt(a, 'IdFiscaleIVA/IdCodice') || null,
    country: txt(a, 'IdFiscaleIVA/IdPaese') || null,
    cf: txt(a, 'CodiceFiscale') || null,
  };
}

export function parseFatturaXml(xml: string): ParsedInvoice[] {
  const root = parseXml(xml);
  const fe = findDeep(root, 'FatturaElettronica');
  if (!fe) throw new Error('Non è una fattura elettronica');
  const head = xq(fe, 'FatturaElettronicaHeader');
  const seller = party(xq(head, 'CedentePrestatore'));
  const buyer = party(xq(head, 'CessionarioCommittente'));
  return xqa(fe, 'FatturaElettronicaBody').map((b) => {
    const g = xq(b, 'DatiGenerali/DatiGeneraliDocumento');
    const lines: VatLine[] = xqa(b, 'DatiBeniServizi/DatiRiepilogo').map((r) => ({
      rate: Number(txt(r, 'AliquotaIVA').replace(',', '.')) || 0,
      nature: txt(r, 'Natura') || null,
      taxable_cents: cents(txt(r, 'ImponibileImporto')),
      vat_cents: cents(txt(r, 'Imposta')),
      esigibilita: txt(r, 'EsigibilitaIVA') || null,
    }));
    const taxable = lines.reduce((s, l) => s + l.taxable_cents, 0);
    const vat = lines.reduce((s, l) => s + l.vat_cents, 0);
    const stamp = cents(txt(g, 'DatiBollo/ImportoBollo'));
    const totalTxt = txt(g, 'ImportoTotaleDocumento');
    const withholding = xqa(g, 'DatiRitenuta').reduce((s, r) => s + cents(txt(r, 'ImportoRitenuta')), 0);
    const due = xqa(b, 'DatiPagamento')
      .flatMap((p) => xqa(p, 'DettaglioPagamento'))
      .map((d) => ({ date: txt(d, 'DataScadenzaPagamento'), cents: cents(txt(d, 'ImportoPagamento')) }))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date));
    const firstLine = xq(b, 'DatiBeniServizi/DettaglioLinee');
    return {
      doc_type: txt(g, 'TipoDocumento') || 'TD01',
      number: txt(g, 'Numero'),
      date: txt(g, 'Data').slice(0, 10),
      currency: txt(g, 'Divisa') || 'EUR',
      seller,
      buyer,
      lines,
      taxable_cents: taxable,
      vat_cents: vat,
      total_cents: totalTxt ? cents(totalTxt) : taxable + vat + stamp,
      withholding_cents: withholding,
      stamp_cents: stamp,
      due_dates: due,
      description: txt(firstLine, 'Descrizione').replace(/\s+/g, ' ').slice(0, 120),
    };
  });
}

// ---------- Contenitori: p7m firmati e zip ----------

function decodeText(bytes: Uint8Array): string {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 200));
  const enc = /encoding=["']([\w-]+)["']/i.exec(head)?.[1]?.toLowerCase();
  try {
    return new TextDecoder(enc && enc !== 'utf-8' ? enc : 'utf-8', { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** Estrae l'XML da una busta CADES (.p7m): legge la struttura ASN.1 e ricompone il contenuto firmato. */
export function extractP7m(input: Uint8Array): Uint8Array {
  let data = input;
  if (data[0] !== 0x30) {
    // a volte il p7m arriva codificato in base64
    const s = new TextDecoder('latin1').decode(data).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    const bin = atob(s);
    data = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  }
  const found: Uint8Array[] = [];
  const marker = new TextEncoder().encode('FatturaElettronica');
  const contains = (b: Uint8Array) => {
    outer: for (let i = 0; i + marker.length <= b.length; i++) {
      for (let j = 0; j < marker.length; j++) if (b[i + j] !== marker[j]) continue outer;
      return true;
    }
    return false;
  };
  // percorre gli elementi BER; restituisce la posizione dopo l'elemento
  function walk(pos: number, end: number, collect: Uint8Array[] | null): number {
    while (pos < end) {
      const tag = data[pos++];
      if (tag === 0 && data[pos] === 0) return pos + 1; // fine di un elemento a lunghezza indefinita
      let len = data[pos++];
      let indefinite = false;
      if (len === 0x80) indefinite = true;
      else if (len & 0x80) {
        const n = len & 0x7f;
        len = 0;
        for (let k = 0; k < n; k++) len = len * 256 + data[pos++];
      }
      const constructed = (tag & 0x20) !== 0;
      const isOctet = (tag & 0x1f) === 0x04 && (tag & 0xc0) === 0;
      if (constructed) {
        const parts: Uint8Array[] | null = isOctet ? [] : collect;
        const next = indefinite ? walk(pos, end, parts) : (walk(pos, pos + len, parts), pos + len);
        if (isOctet && parts) {
          const total = parts.reduce((s, p) => s + p.length, 0);
          const joined = new Uint8Array(total);
          let o = 0;
          for (const p of parts) { joined.set(p, o); o += p.length; }
          if (collect) collect.push(joined);
          else if (contains(joined)) found.push(joined);
        }
        pos = next;
      } else {
        const content = data.subarray(pos, pos + len);
        if (isOctet) {
          if (collect) collect.push(content);
          else if (contains(content)) found.push(content);
        }
        pos += len;
      }
      if (found.length) return end;
    }
    return pos;
  }
  walk(0, data.length, null);
  if (!found.length) throw new Error('Nel file firmato non c’è una fattura leggibile');
  return found[0];
}

/** Elenca i file di uno zip (supporta i metodi stored e deflate). */
export async function unzip(data: Uint8Array): Promise<{ name: string; data: Uint8Array }[]> {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Archivio zip non valido');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out: { name: string; data: Uint8Array }[] = [];
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    const lstart = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const comp = data.subarray(lstart, lstart + csize);
    if (method === 0) out.push({ name, data: comp.slice() });
    else if (method === 8) {
      const ds = new DecompressionStream('deflate-raw');
      const buf = await new Response(new Blob([comp.slice()]).stream().pipeThrough(ds)).arrayBuffer();
      out.push({ name, data: new Uint8Array(buf) });
    }
  }
  return out;
}

export interface FileResult {
  file: string;
  invoices: ParsedInvoice[];
  error?: string;
}

/** Legge un file qualsiasi tra .xml, .p7m e .zip (anche zip di zip). */
export async function readInvoiceFile(name: string, data: Uint8Array): Promise<FileResult[]> {
  const lower = name.toLowerCase();
  try {
    if (lower.endsWith('.zip') || (data[0] === 0x50 && data[1] === 0x4b)) {
      const out: FileResult[] = [];
      for (const f of await unzip(data)) {
        const l = f.name.toLowerCase();
        if (l.endsWith('.xml') || l.endsWith('.p7m') || l.endsWith('.zip')) out.push(...(await readInvoiceFile(f.name, f.data)));
      }
      return out;
    }
    const xmlBytes = lower.endsWith('.p7m') ? extractP7m(data) : data;
    return [{ file: name, invoices: parseFatturaXml(decodeText(xmlBytes)) }];
  } catch (e) {
    return [{ file: name, invoices: [], error: e instanceof Error ? e.message : String(e) }];
  }
}

export const DOC_TYPES: Record<string, string> = {
  TD01: 'Fattura',
  TD02: 'Acconto su fattura',
  TD03: 'Acconto su parcella',
  TD04: 'Nota di credito',
  TD05: 'Nota di debito',
  TD06: 'Parcella',
  TD16: 'Integrazione reverse charge interno',
  TD17: 'Autofattura servizi dall’estero',
  TD18: 'Acquisto beni intra UE',
  TD19: 'Acquisto beni ex art. 17',
  TD20: 'Autofattura (regolarizzazione)',
  TD21: 'Autofattura per splafonamento',
  TD24: 'Fattura differita',
  TD25: 'Fattura differita (triangolare)',
  TD26: 'Cessione beni ammortizzabili',
  TD27: 'Autoconsumo o omaggio',
  TD28: 'Acquisto da San Marino',
};
/** Documenti che integrano l'IVA del committente (reverse charge): IVA a debito e a credito insieme. */
export const REVERSE_TYPES = new Set(['TD16', 'TD17', 'TD18', 'TD19', 'TD28']);
