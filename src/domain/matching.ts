// Abbinamento movimento ↔ scadenza o abbonamento: importo con tolleranza, data vicina, nome simile.
// Quando l'app non è sicura non decide da sola: mette il caso tra i "dubbi" e chiede a chi la usa.
import type { Db } from '../db/database';
import { merchantKey, normalizeDescription } from './rules';
import { nextDue, type Reminder } from './plans';

/** Tolleranze. "Vicino" = abbinamento automatico possibile; "largo" = solo come domanda. */
export const MATCH = {
  /** importo vicino: entro il 3% o 1 € (es. 22 € scritti a mano, 21,97 € addebitati) */
  amountClose: (want: number) => Math.max(100, Math.round(Math.abs(want) * 0.03)),
  /** importo largo: entro il 25% o 2 € (es. aumento di prezzo da 22 a 24 €) */
  amountLoose: (want: number) => Math.max(200, Math.round(Math.abs(want) * 0.25)),
  dateClose: 10,
  dateLoose: 20,
};

// parole che non distinguono un esercente da un altro
const GENERIC = new Set([
  'abbonamento', 'abbonamenti', 'bolletta', 'bollette', 'rata', 'rate', 'canone', 'pagamento', 'addebito', 'sdd', 'sepa',
  'mensile', 'annuale', 'servizio', 'servizi', 'spesa', 'spese', 'carta', 'pos', 'bonifico', 'subscription', 'payment',
  'the', 'and', 'per', 'del', 'della', 'con', 'srl', 'spa', 'ltd', 'inc', 'com', 'www', 'eur', 'presso',
]);

const words = (s: string) => normalizeDescription(s).split(' ').filter((w) => w.length > 2 && !GENERIC.has(w));

/** Distanza tra due parole contando anche lo scambio di due lettere vicine (Netlfix ↔ Netflix). */
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

function wordFound(w: string, txWords: string[], compact: string): boolean {
  if (txWords.includes(w)) return true;
  if (w.length >= 4 && compact.includes(w)) return true; // "amazon" in "amazonprime", "claude" in "claudeai"
  return txWords.some((t) => {
    if (w.length >= 4 && t.length >= 4 && (t.startsWith(w) || w.startsWith(t))) return true;
    return w.length >= 5 && t.length >= 5 && editDistance(w, t) <= 1;
  });
}

/**
 * Quanto il nome scritto a mano somiglia alla descrizione del movimento:
 * 'forte' = almeno metà delle parole distintive (o lo stesso esercente già imparato), 'nessuna' altrimenti.
 */
export function nameSimilarity(title: string, description: string, learnedKey?: string | null): 'forte' | 'nessuna' {
  if (learnedKey) {
    const k = merchantKey(description) || normalizeDescription(description);
    if (k && k === learnedKey) return 'forte';
  }
  const mine = words(title);
  if (!mine.length) return 'nessuna';
  const tw = normalizeDescription(description).split(' ').filter((w) => w.length > 1);
  const compact = tw.join('');
  const found = mine.filter((w) => wordFound(w, tw, compact)).length;
  return found >= Math.ceil(mine.length / 2) ? 'forte' : 'nessuna';
}

export interface Candidate {
  id: number;
  account_id: number;
  date: string;
  amount_cents: number;
  description: string;
}

export interface Fit {
  amount: 'vicino' | 'largo' | null;
  date: 'vicino' | 'largo' | null;
  name: 'forte' | 'nessuna';
  /** più basso = più somigliante (per scegliere il migliore tra più candidati) */
  score: number;
}

/** Confronta un movimento con la scadenza attesa (importo con segno, data, conto). */
export function fit(r: Pick<Reminder, 'title' | 'amount_cents' | 'account_id' | 'sub_key'>, due: string, tx: Candidate, account: number | null): Fit | null {
  const want = r.amount_cents;
  if (!want || Math.sign(want) !== Math.sign(tx.amount_cents)) return null;
  if (account && tx.account_id !== account) return null;
  const diff = Math.abs(Math.abs(tx.amount_cents) - Math.abs(want));
  const days = Math.abs((Date.parse(tx.date) - Date.parse(due)) / 86400000);
  const amount = diff <= MATCH.amountClose(want) ? 'vicino' : diff <= MATCH.amountLoose(want) ? 'largo' : null;
  const date = days <= MATCH.dateClose ? 'vicino' : days <= MATCH.dateLoose ? 'largo' : null;
  if (!amount || !date) return null;
  const name = nameSimilarity(r.title, tx.description, r.sub_key);
  return { amount, date, name, score: diff / Math.max(1, Math.abs(want)) * 10 + days / 10 + (name === 'forte' ? 0 : 5) };
}

// ---------- Dubbi: "Sono indeciso: questo movimento è l'abbonamento X?" ----------

export interface MatchDoubt {
  tx_id: number;
  reminder_id: number;
  /** scadenza a cui si riferisce (se nel frattempo è già stata pagata, il dubbio decade) */
  due_date: string;
  /** perché l'app è indecisa, in parole semplici */
  reason: string;
}

const DOUBTS = 'match_doubts';
const REJECTED = 'match_rejected';

function readJson<T>(db: Db, key: string): T[] {
  try {
    const v = JSON.parse(db.getMeta(key) ?? '[]');
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

export function rejectedPairs(db: Db): Set<string> {
  return new Set(readJson<string>(db, REJECTED));
}

export const pairKey = (txId: number, reminderId: number) => `${txId}:${reminderId}`;

export function addDoubts(db: Db, add: MatchDoubt[]) {
  if (!add.length) return;
  // i dubbi superati si tolgono qui, quando se ne aggiungono di nuovi
  const cur: MatchDoubt[] = listDoubts(db).map(({ tx_id, reminder_id, due_date, reason }) => ({ tx_id, reminder_id, due_date, reason }));
  const seen = new Set(cur.map((d) => pairKey(d.tx_id, d.reminder_id)));
  for (const d of add) if (!seen.has(pairKey(d.tx_id, d.reminder_id))) { cur.push(d); seen.add(pairKey(d.tx_id, d.reminder_id)); }
  db.setMeta(DOUBTS, JSON.stringify(cur));
}

export interface DoubtView extends MatchDoubt {
  tx: { date: string; amount_cents: number; description: string; account_id: number };
  reminder: { title: string; amount_cents: number; kind: string | null };
}

/** Dubbi ancora aperti (salta quelli superati: movimento già abbinato o cancellato, scadenza cambiata). Non scrive: si chiama anche mentre si disegna. */
export function listDoubts(db: Db): DoubtView[] {
  const cur = readJson<MatchDoubt>(db, DOUBTS);
  const out: DoubtView[] = [];
  for (const d of cur) {
    const tx = db.get<{ date: string; amount_cents: number; description: string; account_id: number; plan_ref: string | null }>(
      'SELECT date, amount_cents, description, account_id, plan_ref FROM transactions WHERE id = ?', [d.tx_id]);
    const r = db.get<Reminder>('SELECT * FROM reminders WHERE id = ?', [d.reminder_id]);
    if (!tx || tx.plan_ref || !r || r.done || r.due_date !== d.due_date || r.amount_cents == null) continue;
    out.push({ ...d, tx, reminder: { title: r.title, amount_cents: r.amount_cents, kind: r.kind ?? null } });
  }
  return out;
}

function dropDoubts(db: Db, keep: (d: MatchDoubt) => boolean) {
  db.setMeta(DOUBTS, JSON.stringify(readJson<MatchDoubt>(db, DOUBTS).filter(keep)));
}

/**
 * "Sì, è questo": il movimento paga la scadenza. Come l'abbinamento automatico (categoria, prossima
 * scadenza) e in più impara l'esercente, così la prossima volta l'app non chiede. Per un abbonamento
 * con prezzo cambiato aggiorna l'importo.
 */
export function confirmDoubt(db: Db, txId: number, reminderId: number) {
  const d = readJson<MatchDoubt>(db, DOUBTS).find((x) => x.tx_id === txId && x.reminder_id === reminderId);
  const r = db.get<Reminder>('SELECT * FROM reminders WHERE id = ?', [reminderId]);
  const tx = db.get<{ amount_cents: number; description: string; category_id: number | null }>('SELECT amount_cents, description, category_id FROM transactions WHERE id = ?', [txId]);
  if (!r || !tx) return;
  const due = d?.due_date ?? r.due_date;
  db.transaction(() => {
    const cat = tx.category_id ?? r.category_id;
    db.run(
      "UPDATE transactions SET plan_ref = ?, category_id = ?, category_source = CASE WHEN category_id IS NULL AND ? IS NOT NULL THEN 'regola' ELSE category_source END WHERE id = ?",
      [`r:${r.id}:${due}`, cat, cat, txId], false,
    );
    const key = merchantKey(tx.description) || normalizeDescription(tx.description);
    if (key && !r.sub_key) db.run('UPDATE reminders SET sub_key = ? WHERE id = ?', [key, r.id], false);
    if (r.kind === 'abbonamento' && tx.amount_cents !== r.amount_cents) db.run('UPDATE reminders SET amount_cents = ? WHERE id = ?', [tx.amount_cents, r.id], false);
    if (r.due_date === due) {
      const next = nextDue(r);
      if (next) db.run('UPDATE reminders SET due_date = ? WHERE id = ?', [next, r.id], false);
      else db.run('UPDATE reminders SET done = 1 WHERE id = ?', [r.id], false);
    }
    // il movimento è deciso, e quella scadenza è pagata: via gli altri dubbi su entrambi
    dropDoubts(db, (x) => x.tx_id !== txId && !(x.reminder_id === reminderId && x.due_date === due));
  });
}

/** "No, non è questo": non lo richiede più per questa coppia. */
export function rejectDoubt(db: Db, txId: number, reminderId: number) {
  db.transaction(() => {
    const rej = readJson<string>(db, REJECTED);
    rej.push(pairKey(txId, reminderId));
    db.setMeta(REJECTED, JSON.stringify(rej.slice(-500)));
    dropDoubts(db, (x) => !(x.tx_id === txId && x.reminder_id === reminderId));
  });
}
