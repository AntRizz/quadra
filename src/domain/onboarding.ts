// Prima configurazione guidata: conti scelti da un elenco di banche e app italiane, saldi in una sola schermata,
// entrata del mese, tetti di spesa e obiettivi. Tutto si può cambiare dopo.
import type { Db } from '../db/database';
import type { AccountKind, VoucherMode } from './types';
import { setOpeningVouchers } from './vouchers';
import { createAccount } from './repo';
import { setValuation } from './investRepo';
import { saveGoal, setBudget } from './planRepo';
import { setGoalPlan, setIncomePlan, type IncomePlan } from './month';
import { todayIso } from './dates';

export interface Preset {
  key: string;
  name: string;
  kind: AccountKind;
  /** colore per riconoscerlo a colpo d'occhio (si può cambiare) */
  color: string;
  group: 'Banche' | 'Carte e app di pagamento' | 'Investimenti e risparmio' | 'Altro';
}

const P = (key: string, name: string, kind: AccountKind, color: string, group: Preset['group']): Preset => ({ key, name, kind, color, group });

export const PRESETS: Preset[] = [
  P('bancoposta', 'BancoPosta', 'conto', '#1d4f91', 'Banche'),
  P('intesa', 'Intesa Sanpaolo', 'conto', '#2e7d32', 'Banche'),
  P('isybank', 'isybank', 'conto', '#00a1a1', 'Banche'),
  P('unicredit', 'UniCredit', 'conto', '#c62828', 'Banche'),
  P('bbva', 'BBVA', 'conto', '#1464a5', 'Banche'),
  P('revolut', 'Revolut', 'conto', '#3c4bdc', 'Banche'),
  P('n26', 'N26', 'conto', '#2b6e6e', 'Banche'),
  P('ing', 'ING', 'conto', '#f26722', 'Banche'),
  P('fineco', 'Fineco', 'conto', '#0b3b7a', 'Banche'),
  P('bper', 'BPER', 'conto', '#00703c', 'Banche'),
  P('bancobpm', 'Banco BPM', 'conto', '#3b2a7a', 'Banche'),
  P('mps', 'Monte dei Paschi', 'conto', '#7a1f2b', 'Banche'),
  P('credit-agricole', 'Crédit Agricole', 'conto', '#0d7a6f', 'Banche'),
  P('bnl', 'BNL', 'conto', '#007a4d', 'Banche'),
  P('mediolanum', 'Banca Mediolanum', 'conto', '#1f3a68', 'Banche'),
  P('sella', 'Banca Sella', 'conto', '#7d6b2f', 'Banche'),
  P('hype', 'Hype', 'conto', '#111111', 'Banche'),
  P('bcc', 'BCC / Cassa rurale', 'conto', '#0f7b3f', 'Banche'),
  P('postepay', 'PostePay Evolution', 'prepagata', '#f2c500', 'Carte e app di pagamento'),
  P('paypal', 'PayPal', 'pagamenti', '#1f4aa8', 'Carte e app di pagamento'),
  P('satispay', 'Satispay', 'pagamenti', '#e8353b', 'Carte e app di pagamento'),
  P('carta-credito', 'Carta di credito', 'carta', '#5d5d6e', 'Carte e app di pagamento'),
  P('prepagata', 'Altra prepagata', 'prepagata', '#7a7a8c', 'Carte e app di pagamento'),
  P('directa', 'Directa', 'investimenti', '#0e5aa7', 'Investimenti e risparmio'),
  P('scalable', 'Scalable Capital', 'investimenti', '#2a2a2a', 'Investimenti e risparmio'),
  P('trade-republic', 'Trade Republic', 'investimenti', '#111111', 'Investimenti e risparmio'),
  P('fineco-titoli', 'Fineco titoli', 'investimenti', '#0b3b7a', 'Investimenti e risparmio'),
  P('degiro', 'DEGIRO', 'investimenti', '#00a3e0', 'Investimenti e risparmio'),
  P('moneyfarm', 'Moneyfarm', 'investimenti', '#2bb5a8', 'Investimenti e risparmio'),
  P('deposito', 'Conto deposito', 'risparmio', '#4d6a25', 'Investimenti e risparmio'),
  P('libretto', 'Libretto postale', 'risparmio', '#f2c500', 'Investimenti e risparmio'),
  P('fondo-pensione', 'Fondo pensione', 'previdenza', '#924e87', 'Investimenti e risparmio'),
  P('contanti', 'Contanti', 'contanti', '#8aa33a', 'Altro'),
  P('buoni-pasto', 'Buoni pasto', 'buoni', '#d29b41', 'Altro'),
  P('welfare', 'Welfare aziendale', 'buoni', '#bb5c40', 'Altro'),
];

/** Conti proposti che nascono già a buoni. */
export const PRESET_VOUCHER: Record<string, VoucherMode> = { 'buoni-pasto': 'pasto', welfare: 'welfare' };

export interface ChosenAccount {
  name: string;
  kind: AccountKind;
  color: string | null;
  balance_cents: number;
  /** Conto a buoni: buoni pasto scritti come valore × quantità (il saldo è il loro totale), o welfare. */
  voucher?: { mode: VoucherMode; unit_cents?: number | null; count?: number } | null;
}

export interface SetupInput {
  accounts: ChosenAccount[];
  income: IncomePlan | null;
  /** tetti di spesa mensili per categoria (id → centesimi) */
  budgets: Record<number, number>;
  goals: { name: string; target_cents: number; monthly_cents: number; day: number }[];
}

/** Crea tutto in una volta. I saldi valgono da oggi: i movimenti si importano dal giorno dopo. */
export function applySetup(db: Db, s: SetupInput, today = todayIso()): { accounts: number; budgets: number; goals: number } {
  let accounts = 0, budgets = 0, goals = 0;
  db.transaction(() => {
    for (const a of s.accounts) {
      const valued = a.kind === 'investimenti' || a.kind === 'previdenza';
      const vc = a.voucher;
      const opening = vc?.mode === 'pasto' ? (vc.unit_cents ?? 0) * (vc.count ?? 0) : a.balance_cents;
      const id = createAccount(db, { name: a.name, kind: a.kind, color: a.color, opening_balance_cents: opening, opening_date: today });
      if (vc) setOpeningVouchers(db, id, vc.mode, vc.mode === 'pasto' ? vc.unit_cents ?? null : null, vc.count ?? 0);
      if (valued && a.balance_cents) setValuation(db, id, today, a.balance_cents);
      accounts++;
    }
    if (s.income) setIncomePlan(db, s.income);
    for (const [cat, cents] of Object.entries(s.budgets)) {
      if (cents > 0) { setBudget(db, Number(cat), cents); budgets++; }
    }
    for (const g of s.goals) {
      if (g.target_cents <= 0) continue;
      const id = saveGoal(db, { name: g.name, target_cents: g.target_cents, target_date: null });
      if (g.monthly_cents > 0) setGoalPlan(db, id, { monthly_cents: g.monthly_cents, day: g.day, since: today.slice(0, 7) });
      goals++;
    }
  });
  return { accounts, budgets, goals };
}

/** Categorie proposte per i tetti di spesa (le più comuni), per nome della voce. */
export const BUDGET_SUGGESTIONS = ['Spesa', 'Ristoranti e bar', 'Carburante', 'Affitto', 'Mutuo', 'Luce', 'Gas', 'Internet e telefono', 'Abbonamenti digitali', 'Abbigliamento', 'Palestra e sport', 'Parrucchiere e barbiere', 'Uscite e aperitivi', 'Farmacia', 'Animali', 'Regali', 'Shopping online', 'Mezzi pubblici e treni'];

export const GOAL_SUGGESTIONS = ['Fondo emergenze', 'Auto', 'Casa', 'Viaggio', 'Matrimonio', 'Telefono nuovo', 'Corso', 'Qualcosa per me'];
