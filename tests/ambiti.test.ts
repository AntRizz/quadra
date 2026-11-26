import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as st from '../src/domain/stats';
import * as amb from '../src/domain/ambiti';
import { saveBusinessProfile } from '../src/domain/business';


let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

// "Esempio di un mese" del documento sul modello Casa/Impresa/Insieme (importi inventati)
function month() {
  const db = Db.create(SQL);
  saveBusinessProfile(db, { name: 'Prova', regime: 'agri_art34', inps: 'cd_iap' });
  const casa = repo.createAccount(db, { name: 'Casa', kind: 'conto', opening_balance_cents: 0 });
  const imp = repo.createAccount(db, { name: 'Impresa', kind: 'conto', opening_balance_cents: 0, scope: 'impresa' });
  const cat = (n: string) => repo.listCategories(db).find((c) => c.name === n)!.id;
  const add = (acc: number, cents: number, d: string, c: string | null) =>
    repo.addTransaction(db, { account_id: acc, date: '2026-10-15', amount_cents: cents, description: d, category_id: c ? cat(c) : null, notes: null });
  add(casa, 180000, 'Stipendio', 'Stipendio');
  add(imp, 300000, 'Vendita', 'Vendita prodotti');
  add(imp, -80000, 'Concimi', 'Concimi e fitofarmaci');
  add(casa, -6000, 'Gasolio', 'Gasolio agricolo');
  add(imp, -12000, 'Supermercato', 'Spesa');
  add(casa, -4000, 'Telefono', 'Internet e telefono');
  amb.setCategoryShare(db, cat('Internet e telefono'), 50);
  add(casa, -150000, 'Altre spese', 'Arredamento');
  const out = add(imp, -100000, 'Bonifico a casa', null);
  const inn = add(casa, 100000, 'Bonifico dall’impresa', null);
  repo.linkTransfer(db, out, inn);
  return { db, cat };
}

describe('Casa, Impresa e Insieme', () => {
  it('l’esempio del documento torna in tutte e tre le viste', () => {
    const { db } = month();
    const r = { from: '2026-10-01', to: '2026-10-31' };
    const t = (scope: 'casa' | 'impresa' | 'tutto') => st.totals(db, { ...r, scope });
    expect([t('casa').income_cents, t('casa').expense_cents, t('casa').net_cents]).toEqual([180000, 164000, 16000]);
    expect([t('impresa').income_cents, t('impresa').expense_cents, t('impresa').net_cents]).toEqual([300000, 88000, 212000]);
    expect(t('tutto').net_cents).toBe(228000);
    expect(t('casa').ext_in_cents - t('casa').ext_out_cents).toBe(104000);
    const q = amb.quadratura(db, r.from, r.to);
    expect([q.casa.from_other, q.impresa.from_other]).toEqual([104000, -104000]);
    expect([q.casa.account_change, q.impresa.account_change, q.insieme.account_change]).toEqual([120000, 108000, 228000]);
    expect([q.ok_sum, q.ok_balance]).toEqual([true, true]);
    expect(q.owner_net).toBe(104000);
  });

  it('quota da chiedere solo per le categorie promiscue mai scelte', () => {
    const { db, cat } = month();
    expect(amb.shouldAskShare(db, cat('Internet e telefono'))).toBeNull();
    expect(amb.shouldAskShare(db, cat('Carburante'))).toMatchObject({ name: 'Carburante' });
    expect(amb.shouldAskShare(db, cat('Spesa'))).toBeNull();
    amb.setCategoryShare(db, cat('Carburante'), 0);
    expect(amb.shouldAskShare(db, cat('Carburante'))).toBeNull();
  });
});
