// "Insieme agli altri": spese condivise in gruppo, collette e richieste di denaro.
// Tutto resta sul telefono (meta 'groups'); un gruppo si condivide con un file .quadragruppo che gli altri importano.
// Niente server: chi importa un file aggiornato unisce spese e pagamenti per id, senza doppioni.
import type { Db } from '../db/database';

/** Il proprietario del telefono, dentro un gruppo. */
export const ME = 'io';

export type SplitMode = 'uguale' | 'importi' | 'percentuali' | 'quote';
export const SPLIT_MODES: { value: SplitMode; label: string }[] = [
  { value: 'uguale', label: 'In parti uguali' },
  { value: 'importi', label: 'Per importi' },
  { value: 'percentuali', label: 'Per percentuali' },
  { value: 'quote', label: 'Per quote' },
];

export interface GroupExpense {
  id: string;
  date: string;
  description: string;
  amount_cents: number;
  /** chi ha pagato (ME o il nome di un membro) */
  payer: string;
  mode: SplitMode;
  /** per membro: importo in centesimi, percentuale o numero di quote (con 'uguale' conta solo chi c'è) */
  shares: Record<string, number>;
  /** movimento del conto con cui l'ho pagata io */
  tx_id?: number | null;
}

export interface GroupPayment {
  id: string;
  date: string;
  from: string;
  to: string;
  amount_cents: number;
}

export interface Group {
  id: string;
  name: string;
  kind: 'spese' | 'colletta';
  /** altri membri (io ci sono sempre) */
  members: string[];
  expenses: GroupExpense[];
  payments: GroupPayment[];
  /** solo colletta: obiettivo e chi la raccoglie */
  target_cents?: number | null;
  collector?: string;
  /** per ricevere i soldi: IBAN e intestatario (facoltativi), nome utente PayPal.me */
  iban?: string | null;
  holder?: string | null;
  paypal?: string | null;
  /** richieste mandate da me (per il promemoria dopo 7 giorni); restano sul telefono */
  requests?: { who: string; cents: number; date: string }[];
  updated_at: string;
}

const KEY = 'groups';
const uid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function listGroups(db: Db): Group[] {
  try {
    const v = JSON.parse(db.getMeta(KEY) ?? '[]') as Group[];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function store(db: Db, list: Group[]) {
  db.setMeta(KEY, JSON.stringify(list));
}

export function getGroup(db: Db, id: string): Group | null {
  return listGroups(db).find((g) => g.id === id) ?? null;
}

function put(db: Db, g: Group) {
  const list = listGroups(db);
  const i = list.findIndex((x) => x.id === g.id);
  const next = { ...g, updated_at: new Date().toISOString() };
  if (i >= 0) list[i] = next;
  else list.push(next);
  store(db, list);
}

export function saveGroup(db: Db, g: Pick<Group, 'name' | 'kind' | 'members'> & Partial<Group>): string {
  const prev = g.id ? getGroup(db, g.id) : null;
  const id = g.id ?? uid('g');
  const members = [...new Set(g.members.map((m) => m.trim()).filter((m) => m && m.toLowerCase() !== ME))];
  put(db, {
    expenses: [],
    payments: [],
    ...prev,
    ...g,
    id,
    name: g.name.trim() || 'Gruppo',
    members,
    updated_at: prev?.updated_at ?? new Date().toISOString(),
  });
  return id;
}

export function deleteGroup(db: Db, id: string) {
  store(db, listGroups(db).filter((g) => g.id !== id));
}

export function addExpense(db: Db, groupId: string, e: Omit<GroupExpense, 'id'> & { id?: string }): string {
  const g = getGroup(db, groupId);
  if (!g) throw new Error('Gruppo non trovato');
  const id = e.id ?? uid('e');
  put(db, { ...g, expenses: [...g.expenses.filter((x) => x.id !== id), { ...e, id }].sort((a, b) => a.date.localeCompare(b.date)) });
  return id;
}

export function deleteExpense(db: Db, groupId: string, id: string) {
  const g = getGroup(db, groupId);
  if (g) put(db, { ...g, expenses: g.expenses.filter((x) => x.id !== id) });
}

export function addPayment(db: Db, groupId: string, p: Omit<GroupPayment, 'id'>): string {
  const g = getGroup(db, groupId);
  if (!g) throw new Error('Gruppo non trovato');
  const id = uid('p');
  put(db, { ...g, payments: [...g.payments, { ...p, id }] });
  return id;
}

export function deletePayment(db: Db, groupId: string, id: string) {
  const g = getGroup(db, groupId);
  if (g) put(db, { ...g, payments: g.payments.filter((x) => x.id !== id) });
}

export const everyone = (g: Pick<Group, 'members'>) => [ME, ...g.members];

/**
 * Quanto tocca a ciascuno di una spesa, in centesimi. I resti dei centesimi vanno ai primi della lista,
 * così la somma torna sempre uguale al totale.
 */
export function shareOf(e: Pick<GroupExpense, 'amount_cents' | 'mode' | 'shares'>, members: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  const who = e.mode === 'uguale' ? members.filter((m) => e.shares[m] !== 0) : members.filter((m) => (e.shares[m] ?? 0) > 0);
  if (!who.length) return out;
  if (e.mode === 'importi') {
    for (const m of who) out[m] = Math.round(e.shares[m]);
    return out;
  }
  const weight = (m: string) => (e.mode === 'uguale' ? 1 : e.shares[m]);
  const total = who.reduce((s, m) => s + weight(m), 0);
  let given = 0;
  const raw = who.map((m) => {
    const exact = (e.amount_cents * weight(m)) / total;
    const floor = Math.floor(exact);
    given += floor;
    return { m, floor, rest: exact - floor };
  });
  let left = e.amount_cents - given;
  for (const r of [...raw].sort((a, b) => b.rest - a.rest)) {
    out[r.m] = r.floor + (left > 0 ? 1 : 0);
    if (left > 0) left--;
  }
  return out;
}

/** Controlla che la divisione torni con il totale (importi) o con 100 (percentuali). */
export function splitError(e: Pick<GroupExpense, 'amount_cents' | 'mode' | 'shares'>, members: string[]): string | null {
  const vals = members.map((m) => e.shares[m] ?? 0);
  if (e.mode === 'importi') {
    const s = vals.reduce((a, b) => a + b, 0);
    return s === e.amount_cents ? null : `Gli importi fanno ${(s / 100).toFixed(2).replace('.', ',')} € invece di ${(e.amount_cents / 100).toFixed(2).replace('.', ',')} €.`;
  }
  if (e.mode === 'percentuali') {
    const s = vals.reduce((a, b) => a + b, 0);
    return Math.abs(s - 100) < 0.01 ? null : `Le percentuali fanno ${s.toLocaleString('it-IT')} invece di 100.`;
  }
  if (e.mode === 'quote' && !vals.some((v) => v > 0)) return 'Dai almeno una quota a qualcuno.';
  return null;
}

/** Saldo di ciascuno: positivo = deve ricevere, negativo = deve dare. */
export function balances(g: Group): Record<string, number> {
  const all = everyone(g);
  const b: Record<string, number> = Object.fromEntries(all.map((m) => [m, 0]));
  for (const e of g.expenses) {
    b[e.payer] = (b[e.payer] ?? 0) + e.amount_cents;
    for (const [m, c] of Object.entries(shareOf(e, all))) b[m] = (b[m] ?? 0) - c;
  }
  for (const p of g.payments) {
    b[p.from] = (b[p.from] ?? 0) + p.amount_cents;
    b[p.to] = (b[p.to] ?? 0) - p.amount_cents;
  }
  return b;
}

/** Chi deve cosa a chi, con il minor numero di passaggi (prima i debiti più grandi). */
export function settle(g: Group): { from: string; to: string; amount_cents: number }[] {
  const b = balances(g);
  const debt = Object.entries(b).filter(([, v]) => v < 0).map(([m, v]) => ({ m, v: -v })).sort((a, c) => c.v - a.v);
  const cred = Object.entries(b).filter(([, v]) => v > 0).map(([m, v]) => ({ m, v })).sort((a, c) => c.v - a.v);
  const out: { from: string; to: string; amount_cents: number }[] = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const x = Math.min(debt[i].v, cred[j].v);
    if (x > 0) out.push({ from: debt[i].m, to: cred[j].m, amount_cents: x });
    debt[i].v -= x;
    cred[j].v -= x;
    if (debt[i].v === 0) i++;
    if (cred[j].v === 0) j++;
  }
  return out;
}

/** Colletta: raccolto finora (pagamenti verso chi raccoglie) e chi deve ancora versare. */
export function collection(g: Group): { collected: number; per_head: number; missing: string[] } {
  const collector = g.collector ?? ME;
  const paid = new Map<string, number>();
  for (const p of g.payments) if (p.to === collector) paid.set(p.from, (paid.get(p.from) ?? 0) + p.amount_cents);
  const contributors = everyone(g).filter((m) => m !== collector);
  const target = g.target_cents ?? 0;
  const perHead = contributors.length ? Math.ceil(target / contributors.length) : 0;
  return {
    collected: [...paid.values()].reduce((a, b) => a + b, 0),
    per_head: perHead,
    missing: contributors.filter((m) => (paid.get(m) ?? 0) < perHead),
  };
}

/** Quanto mi è costato davvero il gruppo (la mia parte delle spese), per confrontarlo con quanto ho pagato. */
export function myCost(g: Group): { paid: number; share: number } {
  const all = everyone(g);
  let paid = 0, share = 0;
  for (const e of g.expenses) {
    if (e.payer === ME) paid += e.amount_cents;
    share += shareOf(e, all)[ME] ?? 0;
  }
  return { paid, share };
}

// ---------- Richieste di denaro ----------

export function normalizeIban(s: string): string {
  return s.replace(/\s+/g, '').toUpperCase();
}

/** Controllo dell'IBAN (lunghezza e cifre di controllo, ISO 13616). */
export function validIban(s: string): boolean {
  const iban = normalizeIban(s);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  if (iban.startsWith('IT') && iban.length !== 27) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of v) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

/** Causale riconoscibile all'import: "QDR-" + 6 caratteri del gruppo e del pagamento. */
export function requestRef(groupId: string, who: string): string {
  let h = 0;
  for (const c of `${groupId}|${who}`) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `QDR-${h.toString(36).toUpperCase().padStart(6, '0').slice(-6)}`;
}

/**
 * Testo del QR per il bonifico (standard EPC069-12, "SEPA Credit Transfer"): le app delle banche che lo
 * supportano precompilano beneficiario, IBAN, importo e causale. Non tutte le banche italiane lo leggono.
 */
export function epcPayload(o: { name: string; iban: string; amount_cents: number; text: string }): string {
  const amount = o.amount_cents > 0 ? `EUR${(o.amount_cents / 100).toFixed(2)}` : '';
  return ['BCD', '002', '1', 'SCT', '', o.name.slice(0, 70), normalizeIban(o.iban), amount, '', '', o.text.slice(0, 140)].join('\n');
}

export function paypalLink(user: string, amount_cents: number): string {
  const u = user.trim().replace(/^https?:\/\/(www\.)?paypal\.me\//i, '').replace(/\/.*$/, '');
  return `https://paypal.me/${encodeURIComponent(u)}/${(amount_cents / 100).toFixed(2)}EUR`;
}

/** Messaggio da mandare (WhatsApp, SMS…) per chiedere i soldi. */
export function requestText(g: Group, who: string, amount_cents: number): string {
  const eur = (amount_cents / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
  const lines = [`Ciao ${who}, per "${g.name}" mi devi ${eur}.`];
  if (g.iban && validIban(g.iban)) lines.push(`Bonifico${g.holder ? ` a ${g.holder}` : ''} sull'IBAN ${normalizeIban(g.iban)}, causale ${requestRef(g.id, who)}.`);
  if (g.paypal) lines.push(`Oppure con PayPal: ${paypalLink(g.paypal, amount_cents)}`);
  lines.push('Grazie!');
  return lines.join('\n');
}

/**
 * Riconosce i bonifici ricevuti con la causale di una richiesta e li segna come pagamento verso di me.
 * Restituisce quanti ne ha segnati. Ogni movimento conta una volta sola.
 */
export function matchRequestPayments(db: Db, txs: { id: number; date: string; amount_cents: number; description: string }[]): number {
  const list = listGroups(db);
  const used = new Set(list.flatMap((g) => g.payments.map((p) => p.id)));
  let n = 0;
  for (const t of txs) {
    if (t.amount_cents <= 0) continue;
    const code = t.description.toUpperCase().match(/QDR-[0-9A-Z]{6}/)?.[0];
    if (!code) continue;
    for (const g of list) {
      const who = g.members.find((m) => requestRef(g.id, m) === code);
      const pid = `t${t.id}`;
      if (!who || used.has(pid)) continue;
      g.payments.push({ id: pid, date: t.date, from: who, to: ME, amount_cents: t.amount_cents });
      // mi restituisce dei soldi: non è un'entrata
      db.run('UPDATE transactions SET plan_ref = ?, is_transfer = 1, category_id = NULL, category_source = NULL, transfer_peer_id = NULL WHERE id = ? AND split_of IS NULL', [ref(g.id, pid), t.id], false);
      g.updated_at = new Date().toISOString();
      used.add(pid);
      n++;
    }
  }
  if (n) store(db, list);
  return n;
}

/** Segna che ho chiesto i soldi a qualcuno: dopo 7 giorni, se non ha ancora pagato, arriva un promemoria. */
export function noteRequest(db: Db, groupId: string, who: string, cents: number, date: string) {
  const g = getGroup(db, groupId);
  if (!g) return;
  put(db, { ...g, requests: [...(g.requests ?? []).filter((r) => r.who !== who), { who, cents, date }] });
}

/** Chi deve ancora pagarmi: in un gruppo di spese chi ha saldo negativo verso di me, in una colletta chi non ha versato. */
function stillOwes(g: Group, who: string): boolean {
  if (g.kind === 'colletta') return collection(g).missing.includes(who);
  return settle(g).some((s) => s.from === who && s.to === ME);
}

/** Promemoria da programmare: 7 giorni dopo ogni richiesta ancora aperta. */
export const REMIND_AFTER_DAYS = 7;
export function requestReminders(db: Db, addDays: (d: string, n: number) => string): { key: string; date: string; title: string; source: 'promemoria' }[] {
  const out: { key: string; date: string; title: string; source: 'promemoria' }[] = [];
  for (const g of listGroups(db)) {
    for (const r of g.requests ?? []) {
      if (!stillOwes(g, r.who)) continue;
      out.push({ key: `req|${g.id}|${r.who}|${r.date}`, date: addDays(r.date, REMIND_AFTER_DAYS), title: `Ricorda a ${r.who}: ${g.name}`, source: 'promemoria' });
    }
  }
  return out;
}

// ---------- Collegamento ai movimenti del conto ----------
// La parte degli altri di una spesa che ho pagato io non è una mia spesa: diventa una parte del movimento
// fuori dalle spese (is_transfer, plan_ref 'g:…'), come i prestiti tra persone. Lo stesso per i soldi che mi restituiscono.

const ref = (groupId: string, itemId: string) => `g:${groupId}:${itemId}`;

/** Movimenti che possono essere il pagamento di una spesa del gruppo: stesso importo, entro 7 giorni. */
export function expenseCandidates(db: Db, e: GroupExpense): { id: number; date: string; description: string; account: string }[] {
  return db.all(
    `SELECT t.id, t.date, t.description, a.name AS account FROM transactions t JOIN accounts a ON a.id = t.account_id
      WHERE t.amount_cents = ? AND t.is_transfer = 0 AND t.split_of IS NULL
        AND julianday(t.date) BETWEEN julianday(?) - 7 AND julianday(?) + 7
        AND NOT EXISTS (SELECT 1 FROM transactions p WHERE p.split_of = t.id)
      ORDER BY ABS(julianday(t.date) - julianday(?)) LIMIT 5`,
    [-e.amount_cents, e.date, e.date, e.date],
  );
}

/** Collega la spesa al movimento: la mia parte resta nella sua categoria, quella degli altri esce dalle spese. */
export function linkExpense(db: Db, groupId: string, expenseId: string, txId: number) {
  const g = getGroup(db, groupId);
  const e = g?.expenses.find((x) => x.id === expenseId);
  if (!g || !e) throw new Error('Spesa non trovata');
  const others = e.amount_cents - (shareOf(e, everyone(g))[ME] ?? 0);
  db.transaction(() => {
    if (others >= e.amount_cents) {
      // non era per me: tutto il movimento è anticipato per gli altri
      db.run('UPDATE transactions SET plan_ref = ?, is_transfer = 1, category_id = NULL, category_source = NULL, transfer_peer_id = NULL WHERE id = ?', [ref(g.id, e.id), txId], false);
    } else if (others > 0) {
      const tx = db.get<{ account_id: number; date: string; description: string }>('SELECT account_id, date, description FROM transactions WHERE id = ?', [txId]);
      if (!tx) throw new Error('Movimento non trovato');
      db.run(
        `INSERT INTO transactions (account_id, date, amount_cents, description, category_id, notes, split_of, is_transfer, plan_ref)
         VALUES (?, ?, ?, ?, NULL, ?, ?, 1, ?)`,
        [tx.account_id, tx.date, -others, tx.description, `Quota degli altri · ${g.name}`, txId, ref(g.id, e.id)],
        false,
      );
      db.run('UPDATE transactions SET amount_cents = amount_cents + ? WHERE id = ?', [others, txId], false);
    }
  });
  addExpense(db, g.id, { ...e, tx_id: txId });
}

/** Scollega: il movimento torna intero e conta di nuovo tutto come spesa mia. */
export function unlinkExpense(db: Db, groupId: string, expenseId: string) {
  const g = getGroup(db, groupId);
  const e = g?.expenses.find((x) => x.id === expenseId);
  if (!g || !e) return;
  const r = ref(g.id, e.id);
  db.transaction(() => {
    db.run('DELETE FROM transactions WHERE plan_ref = ? AND split_of IS NOT NULL', [r], false); // il trigger rimette l'importo
    db.run('UPDATE transactions SET plan_ref = NULL, is_transfer = 0 WHERE plan_ref = ?', [r], false);
  });
  addExpense(db, g.id, { ...e, tx_id: null });
}

// ---------- Condivisione con un file ----------

export interface GroupFile {
  quadra_gruppo: 1;
  /** chi ha mandato il file: per lui "io" è questo nome */
  from: string;
  group: Group;
}

/** File da mandare agli altri: "io" diventa il mio nome, così chi lo apre vede le persone giuste. */
export function exportGroup(g: Group, myName: string): string {
  const rename = (m: string) => (m === ME ? myName : m);
  const out: Group = {
    ...g,
    iban: g.iban ?? null,
    expenses: g.expenses.map((e) => ({ ...e, tx_id: null, payer: rename(e.payer), shares: Object.fromEntries(Object.entries(e.shares).map(([k, v]) => [rename(k), v])) })),
    payments: g.payments.map((p) => ({ ...p, from: rename(p.from), to: rename(p.to) })),
    collector: g.collector ? rename(g.collector) : undefined,
    members: g.members,
    requests: undefined,
  };
  return JSON.stringify({ quadra_gruppo: 1, from: myName, group: out } satisfies GroupFile);
}

/**
 * Importa un gruppo ricevuto. myName è il mio nome nel gruppo di chi l'ha mandato: diventa "io".
 * Se il gruppo c'è già, aggiunge spese e pagamenti nuovi (per id) e aggiorna quelli cambiati.
 */
export function importGroup(db: Db, text: string, myName: string): { id: string; added: number } {
  const f = JSON.parse(text) as GroupFile;
  if (f?.quadra_gruppo !== 1 || !f.group?.id) throw new Error('Questo file non è un gruppo di Quadra.');
  const mine = myName.trim();
  const rename = (m: string) => (m === mine ? ME : m);
  const g = f.group;
  const members = [...new Set([f.from, ...g.members].filter((m) => m && m !== mine && m !== ME))];
  const expenses = g.expenses.map((e) => ({ ...e, tx_id: null, payer: rename(e.payer), shares: Object.fromEntries(Object.entries(e.shares).map(([k, v]) => [rename(k), v])) }));
  const payments = g.payments.map((p) => ({ ...p, from: rename(p.from), to: rename(p.to) }));
  const prev = getGroup(db, g.id);
  let added = 0;
  if (prev) {
    const ex = new Map(prev.expenses.map((e) => [e.id, e]));
    for (const e of expenses) {
      if (!ex.has(e.id)) added++;
      ex.set(e.id, { ...e, tx_id: ex.get(e.id)?.tx_id ?? null });
    }
    const pay = new Map(prev.payments.map((p) => [p.id, p]));
    for (const p of payments) {
      if (!pay.has(p.id)) added++;
      pay.set(p.id, p);
    }
    put(db, { ...prev, name: g.name, members: [...new Set([...prev.members, ...members])], expenses: [...ex.values()].sort((a, b) => a.date.localeCompare(b.date)), payments: [...pay.values()], target_cents: g.target_cents ?? prev.target_cents, collector: g.collector ? rename(g.collector) : prev.collector });
  } else {
    added = expenses.length + payments.length;
    put(db, { ...g, members, expenses, payments, collector: g.collector ? rename(g.collector) : undefined, iban: null, holder: null, paypal: null });
  }
  return { id: g.id, added };
}

/** Totale da ricevere e da dare in tutti i gruppi (per la panoramica). */
export function groupTotals(db: Db): { to_receive: number; to_give: number } {
  let rec = 0, give = 0;
  for (const g of listGroups(db)) {
    const v = balances(g)[ME] ?? 0;
    if (v > 0) rec += v;
    else give -= v;
  }
  return { to_receive: rec, to_give: give };
}

