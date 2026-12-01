// Aiuto AI facoltativo per organizzare i movimenti importati.
// Un solo motore per le due strade: stesse istruzioni, stesso formato di risposta, stessa revisione.
//   - "chiave": Quadra chiama direttamente il servizio AI con la chiave API dell'utente;
//   - "copia": l'utente porta istruzioni e movimenti nel suo Claude/ChatGPT/Gemini e incolla qui la risposta.
// Spento di default. Nessun dato esce dal telefono finché l'utente non preme il pulsante che lo invia o lo copia.
import type { Db } from '../db/database';
import type { Rule } from '../domain/types';
import * as repo from '../domain/repo';
import { lightNormalize, merchantKey } from '../domain/rules';
import { cellText, type ColumnMapping, type Grid } from '../import/mapping';

// ---------- Impostazioni ----------

export type AiProvider = 'anthropic' | 'openai' | 'google';
export type AiMode = 'chiave' | 'copia';

export interface AiSettings {
  enabled: boolean;
  mode: AiMode;
  provider: AiProvider;
  model: string;
}

export const PROVIDERS: Record<AiProvider, { label: string; models: string[]; keyHint: string; chat: string; chatLabel: string }> = {
  anthropic: {
    label: 'Claude (Anthropic)',
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    keyHint: 'Inizia con sk-ant-. La crei su platform.claude.com › API keys.',
    chat: 'https://claude.ai/new',
    chatLabel: 'Claude',
  },
  openai: {
    label: 'ChatGPT (OpenAI)',
    models: ['gpt-6.1-terra', 'gpt-6-luna', 'gpt-6.2-sol'],
    keyHint: 'Inizia con sk-. La crei su platform.openai.com › API keys.',
    chat: 'https://chatgpt.com/',
    chatLabel: 'ChatGPT',
  },
  google: {
    label: 'Gemini (Google)',
    models: ['gemini-3.6-flash', 'gemini-3.5-flash-lite'],
    keyHint: 'La crei su aistudio.google.com › Get API key.',
    chat: 'https://gemini.google.com/app',
    chatLabel: 'Gemini',
  },
};

const SKEY = 'ai_settings';
const KKEY = 'ai_api_key';

export const DEFAULT_AI: AiSettings = { enabled: false, mode: 'copia', provider: 'anthropic', model: PROVIDERS.anthropic.models[0] };

export function aiSettings(db: Db): AiSettings {
  try {
    const s = JSON.parse(db.getMeta(SKEY) ?? 'null') as Partial<AiSettings> | null;
    return s ? { ...DEFAULT_AI, ...s } : DEFAULT_AI;
  } catch {
    return DEFAULT_AI;
  }
}

export function saveAiSettings(db: Db, s: AiSettings) {
  db.setMeta(SKEY, JSON.stringify(s));
}

/** La chiave sta nel database cifrato col PIN, come gli altri dati; mai in chiaro nel browser. */
export function aiKey(db: Db): string {
  return db.getMeta(KKEY) ?? '';
}

export function setAiKey(db: Db, key: string) {
  db.setMeta(KKEY, key.trim());
}

/** La strada effettiva: con la chiave solo se c'è davvero una chiave. */
export function effectiveMode(db: Db): AiMode {
  const s = aiSettings(db);
  return s.mode === 'chiave' && aiKey(db) ? 'chiave' : 'copia';
}

// ---------- Riduzione dei dati inviati ----------

/** Toglie dalla descrizione IBAN, numeri di carta, codici lunghi ed email: all'AI servono solo esercente e causale. */
export function maskSensitive(s: string): string {
  return s
    .replace(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?:[A-Z0-9]{1,3})?\b/gi, (m) => (/\d{6}/.test(m.replace(/\s/g, '')) ? ' [IBAN] ' : m))
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, ' [email] ')
    .replace(/\b\d{0,6}\*{2,}\d{3,4}\b/g, ' [carta] ')
    .replace(/\b(?:\d[ -]?){11,18}\d\b/g, ' [numero] ')
    .replace(/\b\d{8,}\b/g, '[codice]')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------- Dati per l'organizzazione dei movimenti ----------

export interface AiItem {
  n: number; // numero progressivo nel messaggio (non l'id del database)
  id: number;
  date: string;
  amount_cents: number;
  description: string; // già ripulita
  account: string;
  category_id: number | null;
  category_source: string | null;
}

export interface AiCategory {
  code: string; // C12
  id: number;
  label: string;
  kind: 'uscita' | 'entrata';
  scope: string;
}

export interface AiContext {
  items: AiItem[];
  categories: AiCategory[];
  examples: string[]; // scelte già fatte dall'utente: "esselunga → C12"
  business: boolean;
}

export const MAX_ITEMS = 150;

export function buildContext(db: Db, ids: number[]): AiContext {
  const list = ids.slice(0, MAX_ITEMS);
  const rows = list.length
    ? db.all<{ id: number; date: string; amount_cents: number; description: string; account: string; category_id: number | null; category_source: string | null }>(
        `SELECT t.id, t.date, t.amount_cents, t.description, a.name AS account, t.category_id, t.category_source
           FROM transactions t JOIN accounts a ON a.id = t.account_id
          WHERE t.id IN (${list.map(() => '?').join(',')}) ORDER BY t.date, t.id`,
        list,
      )
    : [];
  const items = rows.map((r, i) => ({ ...r, n: i + 1, description: maskSensitive(r.description) }));
  const cats = repo.listCategories(db) as (ReturnType<typeof repo.listCategories>[number] & { scope?: string })[];
  const scopeOf = new Map(cats.map((c) => [c.id, c.scope ?? 'casa']));
  const categories = repo.categoryOptions(cats).map((o) => ({ code: `C${o.id}`, id: o.id, label: o.label, kind: o.kind, scope: scopeOf.get(o.id) ?? 'casa' }));
  const known = new Set(categories.map((c) => c.id));
  const byMerchant = new Map<string, { cat: number; n: number }>();
  for (const h of repo.loadHistory(db)) {
    if (!known.has(h.category_id)) continue;
    const k = `${h.merchant}|${h.category_id}`;
    const e = byMerchant.get(k);
    if (e) e.n += h.n;
    else byMerchant.set(k, { cat: h.category_id, n: h.n });
  }
  const examples = [...byMerchant.entries()]
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, 40)
    .map(([k, v]) => `${k.split('|')[0]} → C${v.cat}`);
  return { items, categories, examples, business: !!db.getMeta('business_profile') };
}

const euro = (c: number) => (c / 100).toFixed(2);
const csvCell = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** I movimenti come CSV con il punto e virgola, il formato che i fogli italiani aprono senza domande. */
export function itemsCsv(ctx: AiContext): string {
  return ['n;data;importo;descrizione;conto', ...ctx.items.map((i) => [i.n, i.date, euro(i.amount_cents), csvCell(i.description), csvCell(i.account)].join(';'))].join('\n');
}

const FORMAT = `{
  "quadra_ai": 1,
  "movimenti": [
    { "n": 1, "categoria": "C12", "giroconto": false, "sicurezza": "alta", "regola": "esselunga" },
    { "n": 2, "categoria": null, "giroconto": false, "sicurezza": "bassa", "domanda": "Bonifico a Rossi: è l'affitto o un prestito?", "opzioni": ["C40", "C55"] }
  ]
}`;

/**
 * Istruzioni comuni alle due strade. 'app': risposta solo JSON, i dubbi diventano domande con opzioni
 * a cui l'utente risponde nella schermata di revisione. 'chat': prima le domande in chat, poi il JSON finale.
 */
export function buildCategorizePrompt(ctx: AiContext, where: 'app' | 'chat'): { system: string; user: string } {
  const cats = ctx.categories.map((c) => `${c.code};${c.kind};${ctx.business ? (c.scope === 'impresa' ? 'Impresa' : 'Casa') + ';' : ''}${c.label}`).join('\n');
  const system = [
    "Sei l'assistente di Quadra, un'app italiana di finanza personale e familiare, anche per piccole imprese agricole.",
    "Compito: assegnare a ogni movimento bancario una categoria dall'elenco dato, oppure riconoscerlo come giroconto (soldi spostati tra conti della stessa persona: ricariche di carte proprie, bonifici a se stessi, trasferimenti verso conti deposito o broker).",
    'Regole:',
    '- Usa solo i codici categoria dell\'elenco (es. "C12"). Le uscite (importo negativo) vanno solo su categorie "uscita", le entrate solo su categorie "entrata".',
    ctx.business
      ? '- Ogni categoria è di Casa (famiglia) o dell\'Impresa: scegli la categoria anche in base a chi sostiene davvero la spesa (es. gasolio agricolo, sementi, fitofarmaci, contributi agricoli → Impresa).'
      : '',
    '- "sicurezza": "alta" se sei sicuro, "media" se probabile, "bassa" se stai tirando a indovinare.',
    '- Quando non sei sicuro NON tirare a indovinare: lascia "categoria" a null e scrivi una "domanda" breve in italiano con 2–4 "opzioni" (codici categoria o "giroconto").',
    '- Fai domande solo sui movimenti davvero dubbi (bonifici a persone, prelievi, nomi generici). Movimenti simili tra loro: una domanda sola sul primo, e sugli altri metti "uguale_a": numero del primo.',
    '- "regola": la parte della descrizione che identifica l\'esercente o la controparte, da riusare per i prossimi import (es. "esselunga", "enel energia"). Deve comparire così nella descrizione. Niente date, importi, numeri di carta o parole generiche come "pagamento" o "bonifico". Ometti se il movimento è unico.',
    '- Non inventare movimenti, non cambiare importi o date, non aggiungere categorie nuove.',
    where === 'app'
      ? '- Rispondi SOLO con il JSON nel formato indicato, senza testo prima o dopo.'
      : "- Prima fai all'utente le domande sui movimenti dubbi, tutte insieme in un unico messaggio numerato e con le opzioni scritte per esteso. Dopo le sue risposte, restituisci il JSON finale in un blocco ```json con tutti i movimenti, già sistemati in base alle risposte (lì niente più domande). Se non ci sono dubbi, restituisci subito il JSON.",
    '',
    'Formato della risposta:',
    FORMAT,
  ]
    .filter((l) => l !== '')
    .join('\n');
  const user = [
    'CATEGORIE (codice;tipo;' + (ctx.business ? 'ambito;' : '') + 'gruppo › voce):',
    cats,
    '',
    ctx.examples.length ? 'SCELTE GIÀ FATTE DALL\'UTENTE (esercente → categoria), da seguire per coerenza:\n' + ctx.examples.join('\n') + '\n' : '',
    `MOVIMENTI DA ORGANIZZARE (${ctx.items.length}, importi in euro, negativi = uscite):`,
    itemsCsv(ctx),
  ].join('\n');
  return { system, user };
}

/** Testo unico da incollare in una chat AI: istruzioni + dati. */
export function chatPrompt(ctx: AiContext): string {
  const p = buildCategorizePrompt(ctx, 'chat');
  return `${p.system}\n\n${p.user}\n`;
}

// ---------- Lettura della risposta ----------

/** Cerca il JSON nella risposta: blocco ```json, oppure il primo oggetto { … } bilanciato. */
export function extractJson(text: string): unknown {
  const fences = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1]);
  const candidates = [...fences.reverse(), text];
  for (const c of candidates) {
    const start = c.indexOf('{');
    if (start < 0) continue;
    let depth = 0;
    let inStr = false;
    for (let i = start; i < c.length; i++) {
      const ch = c[i];
      if (inStr) {
        if (ch === '\\') i++;
        else if (ch === '"') inStr = false;
      } else if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try {
          return JSON.parse(c.slice(start, i + 1));
        } catch {
          break;
        }
      }
    }
  }
  throw new Error('Nella risposta non trovo il blocco di dati per Quadra. Chiedi all\'AI: «Dammi il JSON finale per Quadra».');
}

export type Choice = { kind: 'categoria'; category_id: number } | { kind: 'giroconto' };

export interface Proposal {
  item: AiItem;
  choice: Choice | null;
  confidence: 'alta' | 'media' | 'bassa';
  question: string | null;
  options: Choice[];
  pattern: string | null; // regola proposta, già verificata sulla descrizione
}

const GENERIC = new Set(['pagamento', 'bonifico', 'addebito', 'accredito', 'pos', 'carta', 'prelievo', 'giroconto', 'sdd', 'disposizione', 'operazione', 'commissioni', 'ricarica', 'versamento', 'stipendio']);

/** Una regola è utile solo se identifica l'esercente: compare nella descrizione e non è una parola generica. */
export function validPattern(pattern: string | null | undefined, description: string): string | null {
  const p = lightNormalize(String(pattern ?? '')).replace(/[^\p{L}\p{N} .&'-]/gu, '').trim();
  if (p.length < 3 || GENERIC.has(p) || /\d{4,}|\[/.test(p)) return null;
  return lightNormalize(description).includes(p) ? p : null;
}

function parseChoice(v: unknown, ctx: AiContext, amount: number): Choice | null {
  if (v == null || v === '') return null;
  const s = String(v).trim();
  if (/^giroconto$/i.test(s)) return { kind: 'giroconto' };
  const id = Number(s.replace(/^C/i, ''));
  const cat = ctx.categories.find((c) => c.id === id);
  if (!cat) return null;
  if ((cat.kind === 'uscita' && amount > 0) || (cat.kind === 'entrata' && amount < 0)) return null; // segno sbagliato
  return { kind: 'categoria', category_id: id };
}

export function parseCategorizeResponse(text: string, ctx: AiContext): Proposal[] {
  const data = extractJson(text) as { movimenti?: unknown };
  if (!data || !Array.isArray(data.movimenti)) throw new Error('La risposta non ha l\'elenco "movimenti": non è nel formato di Quadra.');
  const byN = new Map(ctx.items.map((i) => [i.n, i]));
  const raw = new Map<number, Record<string, unknown>>();
  for (const m of data.movimenti as Record<string, unknown>[]) {
    const n = Number(m?.n);
    if (byN.has(n) && !raw.has(n)) raw.set(n, m);
  }
  const out: Proposal[] = [];
  for (const item of ctx.items) {
    let m = raw.get(item.n);
    if (!m) continue;
    const same = Number(m.uguale_a);
    if (!m.categoria && !m.giroconto && raw.has(same) && same !== item.n) m = { ...raw.get(same), regola: m.regola ?? raw.get(same)?.regola };
    const choice = m.giroconto === true ? ({ kind: 'giroconto' } as Choice) : parseChoice(m.categoria, ctx, item.amount_cents);
    const options = (Array.isArray(m.opzioni) ? m.opzioni : []).map((o) => parseChoice(o, ctx, item.amount_cents)).filter((o): o is Choice => !!o);
    const conf = String(m.sicurezza ?? '').toLowerCase();
    out.push({
      item,
      choice,
      confidence: conf === 'alta' || conf === 'media' ? conf : 'bassa',
      question: typeof m.domanda === 'string' && m.domanda.trim() && !choice ? m.domanda.trim().slice(0, 300) : null,
      options: dedupe(options),
      pattern: validPattern(m.regola as string, item.description) ?? null,
    });
  }
  if (!out.length) throw new Error('La risposta non contiene nessuno dei movimenti inviati.');
  return out;
}

function dedupe(cs: Choice[]): Choice[] {
  const seen = new Set<string>();
  return cs.filter((c) => {
    const k = c.kind === 'giroconto' ? 'g' : String(c.category_id);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ---------- Salvataggio dopo la revisione ----------

export interface Decision {
  id: number;
  description: string;
  amount_cents: number;
  choice: Choice;
  remember: string | null; // testo della regola da creare, o null
}

/** Applica le scelte confermate dall'utente e crea le regole per i prossimi import. */
export function applyDecisions(db: Db, decisions: Decision[]): { saved: number; rules: number } {
  let rules = 0;
  const existing = db.all<Rule>('SELECT * FROM rules');
  db.transaction(() => {
    for (const d of decisions) {
      if (d.choice.kind === 'giroconto') {
        db.run('UPDATE transactions SET is_transfer = 1, category_id = NULL, category_source = NULL, review = NULL WHERE id = ?', [d.id], false);
      } else {
        db.run("UPDATE transactions SET category_id = ?, category_source = 'manuale', is_transfer = 0, review = NULL WHERE id = ? AND transfer_peer_id IS NULL", [d.choice.category_id, d.id], false);
      }
    }
  });
  for (const d of decisions) {
    const pattern = d.remember ? validPattern(d.remember, d.description) : null;
    if (!pattern) continue;
    const giro = d.choice.kind === 'giroconto';
    const catId = d.choice.kind === 'categoria' ? d.choice.category_id : null;
    const direction = d.amount_cents < 0 ? 'uscite' : 'entrate';
    if (existing.some((r) => lightNormalize(r.pattern) === pattern && r.direction === direction && (giro ? !!r.mark_transfer : r.category_id === catId))) continue;
    const id = repo.createRule(db, { match_type: 'contiene', pattern, direction, category_id: catId, mark_transfer: giro });
    existing.push({ id, priority: 100, match_type: 'contiene', pattern, direction, amount_min_cents: null, amount_max_cents: null, account_id: null, category_id: catId, mark_transfer: giro ? 1 : 0, enabled: 1 });
    rules++;
  }
  return { saved: decisions.length, rules };
}

/** Testo predefinito della regola quando l'AI non ne propone una: l'esercente, se compare nella descrizione. */
export function fallbackPattern(description: string): string | null {
  return validPattern(merchantKey(description), description);
}

// ---------- Riconoscimento delle colonne ----------

export function buildColumnsPrompt(grid: Grid, where: 'app' | 'chat'): { system: string; user: string } {
  const rows = grid.slice(0, 12).map((r, i) => `riga ${i + 1}: ` + r.map((c, j) => `[${j + 1}] ${maskSensitive(cellText(c)).slice(0, 60)}`).join(' | '));
  const system = [
    "Sei l'assistente di Quadra. Ti mostro l'inizio di un file di movimenti esportato da una banca italiana o europea.",
    'Indica quale riga contiene le intestazioni e quale colonna (numero da 1) contiene ciascun dato.',
    "Se gli importi sono in un'unica colonna con il segno usa \"importo\" e lascia \"dare\"/\"avere\" a null; se ci sono due colonne separate per uscite ed entrate usa \"dare\" e \"avere\" e lascia \"importo\" a null.",
    '"inverti_segni": true solo se le spese risultano positive (tipico delle carte di credito).',
    where === 'app' ? 'Rispondi SOLO con il JSON, senza altro testo.' : 'Rispondi con il JSON in un blocco ```json.',
    'Formato:',
    '{ "quadra_ai": 1, "colonne": { "riga_intestazione": 1, "data": 1, "descrizione": [3, 4], "importo": 5, "dare": null, "avere": null, "commissione": null, "stato": null, "valuta": null, "ordine_data": "gg/mm" | "mm/gg", "inverti_segni": false } }',
  ].join('\n');
  return { system, user: rows.join('\n') };
}

export function parseColumnsResponse(text: string, grid: Grid): ColumnMapping {
  const data = extractJson(text) as { colonne?: Record<string, unknown> };
  const c = data?.colonne;
  if (!c) throw new Error('La risposta non ha il blocco "colonne".');
  const headerRow = Math.max(0, Number(c.riga_intestazione) - 1 || 0);
  const width = Math.max(...grid.slice(0, 20).map((r) => r.length), 0);
  const col = (v: unknown): number | null => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= width ? n - 1 : null;
  };
  const date = col(c.data);
  if (date == null) throw new Error('L\'AI non ha indicato la colonna della data.');
  const description = (Array.isArray(c.descrizione) ? c.descrizione : [c.descrizione]).map(col).filter((x): x is number => x != null).slice(0, 2);
  const amount = col(c.importo);
  const debit = amount == null ? col(c.dare) : null;
  const credit = amount == null ? col(c.avere) : null;
  if (amount == null && debit == null && credit == null) throw new Error('L\'AI non ha indicato la colonna degli importi.');
  return {
    headerRow: Math.min(headerRow, Math.max(0, grid.length - 1)),
    date,
    description,
    amount,
    debit,
    credit,
    fee: col(c.commissione),
    currency: col(c.valuta),
    status: col(c.stato),
    dateOrder: String(c.ordine_data ?? '').startsWith('mm') ? 'mdy' : 'dmy',
    invertSign: c.inverti_segni === true,
  };
}
