import 'fake-indexeddb/auto';
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as g from '../src/domain/grocery';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

// solo valori di fantasia
function setup() {
  const db = Db.create(SQL);
  const acc = repo.createAccount(db, { name: 'Carta prova', kind: 'conto', opening_balance_cents: 100000 });
  const spesa = g.groceryCategoryIds(db)[0];
  const buy = (date: string, cents: number, desc: string, cat: number | null = spesa) => repo.addTransaction(db, { account_id: acc, date, amount_cents: -cents, description: desc, category_id: cat });
  return { db, acc, spesa, buy };
}

describe('spesa: negozi e riepilogo', () => {
  it('riconosce le insegne dal testo del movimento', () => {
    expect(g.storeFromDescription('PAGAMENTO POS ESSELUNGA MILANO 12/11')).toBe('Esselunga');
    expect(g.storeFromDescription('Pos Ipercoop Centro')).toBe('Coop');
    expect(g.storeFromDescription('MD DISCOUNT 123')).toBe('MD');
    expect(g.storeFromDescription('Bottega Rossi srl')).toBe('Bottega Rossi');
  });

  it('somma la categoria Spesa, media 3 mesi, negozi e tetto proposto', () => {
    const { db, buy } = setup();
    expect(g.groceryCategoryIds(db).length).toBeGreaterThan(0);
    for (const m of ['09', '10', '11']) {
      buy(`2026-${m}-05`, 6000, 'Lidl Italia');
      buy(`2026-${m}-12`, 9000, 'Esselunga');
      buy(`2026-${m}-19`, 6000, 'Lidl Italia');
      buy(`2026-${m}-26`, 9000, 'Esselunga');
    }
    buy('2026-12-03', 5000, 'Lidl Italia');
    buy('2026-12-08', 7000, 'Esselunga');
    buy('2026-12-09', 1000, 'Tabacchi', null); // senza categoria: non conta
    const s = g.grocerySummary(db, '2026-12-10');
    expect(s.spent_cents).toBe(12000);
    expect(s.avg3_cents).toBe(30000);
    expect(s.prev_month_cents).toBe(30000);
    expect(s.visits_month).toBe(2);
    expect(s.avg_ticket_cents).toBe(7500);
    expect(s.stores.map((x) => x.store)).toEqual(['Esselunga', 'Lidl']);
    expect(s.projected_cents).toBe(Math.round((12000 / 10) * 31));
    expect(s.budget_cents).toBeNull();
    expect(g.suggestedBudget(s)).toBe(28000);
    const tips = g.savingTips(s, g.loadGrocery(db));
    expect(tips[0].action).toBe('budget');
    expect(g.applySuggestedBudget(db, s)).toBe(true);
    expect(g.grocerySummary(db, '2026-12-10').budget_cents).toBe(28000);
  });
});

describe('spesa: lista, prezzi e abbinamento al pagamento', () => {
  it('lista senza doppioni, abituali dopo 3 spese, prezzi e rincari', () => {
    const { db } = setup();
    expect(g.addItem(db, 'latte')).toBe(true);
    expect(g.addItem(db, 'Latte ')).toBe(false);
    const day = ['2026-11-02', '2026-11-09', '2026-11-16'];
    const store = ['Conad', 'Lidl', 'Conad'];
    const price = [150, 110, 180];
    day.forEach((d, k) => {
      if (k > 0) g.addItem(db, 'Latte');
      const it = g.loadGrocery(db).list[0];
      g.toggleItem(db, it.id);
      g.closeTrip(db, { store: store[k], date: d, total_cents: 0, prices: { [it.id]: { cents: price[k] } } });
    });
    const d = g.loadGrocery(db);
    expect(d.list).toHaveLength(0);
    expect(g.staples(d).map((s) => s.name)).toEqual(['Latte']);
    expect(g.addStaples(db)).toBe(1);
    const best = g.bestPrices(g.loadGrocery(db));
    expect(best[0]).toMatchObject({ name: 'Latte', best_store: 'Lidl', best_cents: 110, worst_store: 'Conad', worst_cents: 180 });
    expect(g.priceRises(d)[0]).toMatchObject({ store: 'Conad', pct: 20 });
  });

  it('abbina il pagamento importato, anche dopo; oppure crea il movimento', () => {
    const { db, acc, spesa, buy } = setup();
    // pagamento già presente, senza categoria, addebitato 2 giorni dopo
    const paid = buy('2026-11-04', 4321, 'POS SUPER PROVA', null);
    g.addItem(db, 'Pane');
    g.toggleItem(db, g.loadGrocery(db).list[0].id);
    const r1 = g.closeTrip(db, { store: 'Super prova', date: '2026-11-02', total_cents: 4321 });
    expect(r1.linked).toBe(true);
    expect(r1.trip.tx_id).toBe(paid);
    expect(db.get<{ category_id: number }>('SELECT category_id FROM transactions WHERE id = ?', [paid])?.category_id).toBe(spesa);

    // pagamento non ancora importato: resta in attesa e si abbina dopo
    const r2 = g.closeTrip(db, { store: 'Super prova', date: '2026-11-20', total_cents: 2500 });
    expect(r2.trip.tx_id).toBeNull();
    const later = buy('2026-11-22', 2500, 'POS SUPER PROVA', null);
    expect(g.matchPendingTrips(db, '2026-11-25')).toBe(1);
    expect(g.loadGrocery(db).trips.find((t) => t.id === r2.trip.id)?.tx_id).toBe(later);

    // con il conto scelto e nessun pagamento: crea il movimento in Spesa
    const r3 = g.closeTrip(db, { store: 'Mercato', date: '2026-11-28', total_cents: 1250, account_id: acc });
    expect(r3.created).toBe(true);
    const t = db.get<{ amount_cents: number; category_id: number }>('SELECT amount_cents, category_id FROM transactions WHERE id = ?', [r3.trip.tx_id!]);
    expect(t).toMatchObject({ amount_cents: -1250, category_id: spesa });
  });
});
