// Dati di esempio per provare Quadra senza importare nulla: una famiglia inventata, sei mesi di movimenti,
// un mutuo, scadenze, budget (uno con riporto), un salvadanaio, un portafoglio titoli, i buoni pasto e uno scontrino diviso. Vivono solo in memoria: niente viene salvato sul telefono.
import type { Db } from '../db/database';
import { addDays, addMonths } from './dates';
import { addTransaction, createAccount, detectTransfers } from './repo';
import { addGoalMove, saveGoal, saveLoan, saveReminder, setBudget, setBudgetRollover, setOwnerName } from './planRepo';
import { addOp, setPrice } from './holdings';
import { setValuation } from './investRepo';
import { splitTransaction } from './splits';
import { addVoucherMove, setOpeningVouchers } from './vouchers';

function catId(db: Db, name: string): number | null {
  return db.get<{ id: number }>('SELECT id FROM categories WHERE name = ? ORDER BY id LIMIT 1', [name])?.id ?? null;
}

/** Numeri pseudo-casuali ripetibili: i dati di esempio sono sempre gli stessi. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const ym = (iso: string) => iso.slice(0, 7);
const day = (month: string, d: number) => `${month}-${String(d).padStart(2, '0')}`;

export function seedDemo(db: Db, today: string): void {
  const r = rng(2026);
  const start = `${ym(addMonths(today, -6))}-01`;
  setOwnerName(db, 'Mario Rossi');
  const ids: number[] = [];
  const conto = createAccount(db, { name: 'Conto corrente', kind: 'conto', institution: 'Banca di esempio', opening_balance_cents: 3200_00, opening_date: start });
  const carta = createAccount(db, { name: 'Carta prepagata', kind: 'prepagata', institution: 'Esempio Pay', opening_balance_cents: 150_00, opening_date: start });
  const cash = createAccount(db, { name: 'Contanti', kind: 'contanti', opening_balance_cents: 80_00, opening_date: start });

  const C = (n: string) => catId(db, n);
  const tx = (account_id: number, date: string, cents: number, description: string, cat: string | null) => {
    if (date > today) return;
    ids.push(addTransaction(db, { account_id, date, amount_cents: cents, description, category_id: cat ? C(cat) : null }));
  };

  for (let i = 0; i <= 6; i++) {
    const m = ym(addMonths(start, i));
    tx(conto, day(m, 27), 1850_00, 'Bonifico stipendio ACME SRL', 'Stipendio');
    tx(conto, day(m, 1), -620_00, 'Rata mutuo casa', 'Mutuo');
    tx(conto, day(m, 5), -29_90, 'Abbonamento fibra internet', 'Internet e telefono');
    tx(carta, day(m, 12), -12_99, 'Abbonamento streaming', null);
    tx(conto, day(m, 15), -200_00, 'Ricarica carta prepagata', null);
    tx(carta, day(m, 15), 200_00, 'Ricarica da conto corrente', null);
    if (i % 2 === 0) {
      tx(conto, day(m, 20), -Math.round(70_00 + r() * 50_00), 'Bolletta luce', 'Luce');
      tx(conto, day(m, 22), -Math.round(60_00 + r() * 90_00), 'Bolletta gas', 'Gas');
    }
    for (let w = 0; w < 4; w++) {
      tx(conto, day(m, 3 + w * 7), -Math.round(55_00 + r() * 55_00), 'Supermercato', 'Spesa');
      if (r() < 0.6) tx(carta, day(m, 5 + w * 7), -Math.round(15_00 + r() * 30_00), 'Ristorante pizzeria', 'Ristoranti e bar');
    }
    tx(conto, day(m, 9), -Math.round(50_00 + r() * 25_00), 'Distributore carburante', 'Carburante');
    if (r() < 0.5) tx(cash, day(m, 18), -Math.round(8_00 + r() * 20_00), 'Farmacia', 'Farmacia');
    tx(cash, day(m, 25), -Math.round(10_00 + r() * 15_00), 'Mercato', null); // da categorizzare
  }

  // un conto titoli: versamenti mensili dal conto corrente, ETF comprati ogni mese, un BTP, un dividendo
  const broker = createAccount(db, { name: 'Conto titoli', kind: 'investimenti', institution: 'Broker di esempio', opening_balance_cents: 4000_00, opening_date: start });
  const etfPrices = [104.2, 106.9, 103.8, 108.4, 111.1, 113.6, 116.3];
  for (let i = 0; i <= 6; i++) {
    const m = ym(addMonths(start, i));
    if (day(m, 2) > today) break;
    tx(conto, day(m, 2), -150_00, 'Bonifico verso conto titoli', null);
    tx(broker, day(m, 2), 150_00, 'Bonifico dal conto corrente', null);
    addOp(db, { account_id: broker, date: day(m, 3), kind: 'acquisto', symbol: 'VWCE', name: 'ETF azionario globale (esempio)', asset_class: 'etf', quantity: i === 0 ? 30 : 1, price: etfPrices[i], fees_cents: 1_00 });
  }
  addOp(db, { account_id: broker, date: day(ym(addMonths(start, 1)), 10), kind: 'acquisto', symbol: 'BTP-ESEMPIO', name: 'BTP 2033 (esempio)', asset_class: 'titoli_stato', quantity: 8, price: 98.4, fees_cents: 2_95 });
  addOp(db, { account_id: broker, date: day(ym(addMonths(start, 3)), 15), kind: 'dividendo', symbol: 'BTP-ESEMPIO', quantity: 0, price: 0, amount_cents: 13_72 });
  addOp(db, { account_id: broker, date: day(ym(addMonths(start, 5)), 8), kind: 'vendita', symbol: 'VWCE', quantity: 4, price: 111.5, fees_cents: 1_00 });
  setPrice(db, 'VWCE', 117.4, today);
  setPrice(db, 'BTP-ESEMPIO', 100.15, today);
  setValuation(db, broker, addMonths(start, 3), 4720_00);
  setValuation(db, broker, addDays(today, -1), 5060_00);

  detectTransfers(db, ids); // le ricariche della carta e i bonifici al broker sono giroconti

  // uno scontrino del supermercato con dentro anche cibo per il gatto e prodotti per la casa
  const sup = db.get<{ id: number }>("SELECT id FROM transactions WHERE description = 'Supermercato' AND date <= ? ORDER BY date DESC LIMIT 1", [today]);
  const animali = C('Animali');
  const manut = C('Manutenzione');
  if (sup && animali && manut) splitTransaction(db, sup.id, [{ category_id: animali, amount_cents: 18_40 }, { category_id: manut, amount_cents: 9_90 }]);

  const mutuoStart = addMonths(`${ym(today)}-01`, -36);
  saveLoan(db, { name: 'Mutuo casa', kind: 'mutuo', lender: 'Banca di esempio', principal_cents: 120000_00, annual_rate: 3.1, first_date: mutuoStart, months: 300, method: 'francese', account_id: conto, notes: null });
  saveReminder(db, { title: 'TARI', amount_cents: -160_00, due_date: addDays(today, 3), recurrence: 'semestrale', category_id: C('TARI'), account_id: conto, notice_days: 7, notes: null });
  saveReminder(db, { title: 'Bollo auto', amount_cents: -210_00, due_date: addDays(today, 40), recurrence: 'annuale', category_id: C('Bollo auto'), account_id: conto, notice_days: 10, notes: null });
  saveReminder(db, { title: 'Assicurazione RC auto', amount_cents: -480_00, due_date: addDays(today, 75), recurrence: 'annuale', category_id: C('Assicurazione RC auto'), account_id: conto, notice_days: 15, notes: null });
  const spesa = C('Spesa');
  if (spesa) setBudget(db, spesa, 400_00);
  const risto = C('Ristoranti e bar');
  if (risto) {
    setBudget(db, risto, 100_00);
    setBudgetRollover(db, risto, true, ym(addMonths(today, -3)));
  }
  // buoni pasto da 8 €: 18 al mese con lo stipendio, spesi a 2-3 alla volta al supermercato
  const bp = createAccount(db, { name: 'Buoni pasto', kind: 'buoni', opening_balance_cents: 12 * 8_00, opening_date: start });
  setOpeningVouchers(db, bp, 'pasto', 8_00, 12);
  for (let i = 0; i <= 6; i++) {
    const m = ym(addMonths(start, i));
    if (day(m, 27) <= today) addVoucherMove(db, { account_id: bp, date: day(m, 27), count: 18, direction: 'carico' });
    for (let w = 0; w < 4; w++) {
      const d = day(m, 6 + w * 7);
      if (d <= today) addVoucherMove(db, { account_id: bp, date: d, count: 2 + (w % 2), direction: 'spesa', description: 'Supermercato con buoni' });
    }
  }
  const g = saveGoal(db, { name: 'Vacanze estive', target_cents: 1500_00, target_date: `${Number(today.slice(0, 4)) + 1}-07-01`, scope: 'casa' });
  addGoalMove(db, g, 400_00, addDays(today, -20), 'Primo accantonamento');
}
