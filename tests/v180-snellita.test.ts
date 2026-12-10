// 1.8.0: tolti aiuto AI, Impresa, Spesa, Insieme e Calcolatori. Un archivio o un backup fatto con le
// versioni precedenti (con quei dati dentro) deve aprirsi e funzionare come prima. Solo dati inventati.
import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import * as st from '../src/domain/stats';
import { saveBusinessProfile } from '../src/domain/business';
import { buildDashboard } from '../src/domain/reports';
import { outlook } from '../src/domain/outlook';
import { netWorthHistory } from '../src/domain/history';
import { deriveKey, decryptWithPin, encrypt } from '../src/crypto/vault';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

/** Archivio come lo lasciava la 1.7.0 a chi usava le parti tolte. */
function oldArchive(): Db {
  const db = Db.create(SQL);
  saveBusinessProfile(db, { name: 'Azienda Prova', regime: 'semplificato', inps: 'cd_iap', vat_number: '01234567890' });
  const casa = repo.createAccount(db, { name: 'Conto casa', kind: 'conto' });
  const imp = repo.createAccount(db, { name: 'Conto azienda', kind: 'conto', scope: 'impresa' });
  repo.addTransaction(db, { account_id: casa, date: '2026-11-03', amount_cents: -4500, description: 'Supermercato', category_id: null });
  repo.addTransaction(db, { account_id: imp, date: '2026-11-05', amount_cents: 120000, description: 'Bonifico cliente', category_id: null });
  db.run(`INSERT INTO invoices (direction, doc_type, number, date, counterpart, taxable_cents, vat_cents, total_cents, withholding_cents, source, dedupe)
          VALUES ('emessa','TD01','1','2026-10-01','Cliente',10000,2200,12200,0,'manuale','d1')`);
  plan.saveLoan(db, { name: 'Trattore', kind: 'finanziamento', lender: null, principal_cents: 1_200_000, annual_rate: 5, first_date: '2026-12-01', months: 24, method: 'francese', account_id: imp, notes: null, freq: 1, scope: 'impresa' });
  db.setMeta('groups', JSON.stringify({ groups: [{ id: 'g1', name: 'Cena', members: ['Io', 'Luca'], expenses: [] }] }));
  db.setMeta('grocery', JSON.stringify({ items: [{ id: 1, name: 'Pane', done: false }] }));
  db.setMeta('ai_settings', JSON.stringify({ enabled: true, provider: 'anthropic', key: 'sk-ant-finta', model: 'x' }));
  db.setMeta('data_version', '4');
  return db;
}

describe('dati delle parti tolte nella 1.8.0', () => {
  it('un backup della 1.7.0 si ripristina e tutte le schermate rimaste si calcolano', async () => {
    const vk = await deriveKey('246810', undefined, 1000);
    const blob = await encrypt(vk, oldArchive().export());
    const { plain } = await decryptWithPin('246810', blob);
    const db = Db.create(SQL, plain);
    expect(repo.upgradeData(db)).toBe(true);
    const today = '2026-12-10';
    expect(() => buildDashboard(db, today, null, null)).not.toThrow();
    expect(() => outlook(db, today, null, 365, null)).not.toThrow();
    expect(() => netWorthHistory(db, 12, today, null, null)).not.toThrow();
    expect(() => plan.alerts(db, today)).not.toThrow();
    // niente più avvisi o scadenze dell'impresa (fatture, F24): restano rate e IMU
    expect(plan.alerts(db, today).some((a) => /[Ff]attur|F24|tasse/.test(a.text))).toBe(false);
    expect(plan.agenda(db, today, '2027-06-30').some((i) => i.source === 'fattura')).toBe(false);
    expect(plan.agenda(db, today, '2027-06-30').some((i) => i.source === 'rata')).toBe(true);
    const r: st.Range = { from: '2026-11-01', to: '2026-11-30', scope: 'tutto' };
    expect(st.totals(db, r).income_cents).toBe(120000);
    // conti e movimenti dell'impresa restano, visibili come gli altri
    expect(repo.listAccounts(db).map((a) => a.name).sort()).toEqual(['Conto azienda', 'Conto casa']);
  });

  it('la chiave API dell’aiuto AI tolto viene cancellata dall’archivio, il resto dei dati resta', () => {
    const db = oldArchive();
    repo.upgradeData(db);
    expect(db.getMeta('ai_settings')).toBeNull();
    expect(db.getMeta('groups')).not.toBeNull();
    expect(db.getMeta('business_profile')).not.toBeNull();
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM invoices')!.n).toBe(1);
  });
});

describe('rapporto dell’errore', () => {
  it('dice dove e cosa, senza indirizzi del sito, e tiene solo gli ultimi errori', async () => {
    const sup = await import('../src/platform/support');
    const e = new Error('x is undefined');
    e.stack = 'Error: x is undefined\n    at f (https://antrizz.github.io/quadra/assets/index-abc.js:1:200)';
    const s = sup.errorSummary('conti', e);
    expect(s).toContain('conti: Error: x is undefined');
    expect(s).not.toContain('antrizz.github.io');
    for (let i = 0; i < 8; i++) sup.rememberError('piano', new Error(`e${i}`));
    expect(sup.recentErrors()).toHaveLength(5);
    expect(sup.recentErrors().at(-1)).toContain('e7');
  });
});

describe('richiesta di valutazione', () => {
  it('solo dopo 3 settimane e 8 aperture, poi non prima di 4 mesi', async () => {
    const { shouldAsk } = await import('../src/platform/review');
    const now = new Date('2026-12-31T10:00:00Z');
    expect(shouldAsk(null, now)).toBe(false);
    expect(shouldAsk({ first: '2026-12-20T10:00:00Z', opens: 30, asked: null }, now)).toBe(false); // troppo presto
    expect(shouldAsk({ first: '2026-11-01T10:00:00Z', opens: 3, asked: null }, now)).toBe(false); // poco usata
    expect(shouldAsk({ first: '2026-11-01T10:00:00Z', opens: 8, asked: null }, now)).toBe(true);
    expect(shouldAsk({ first: '2026-06-01T10:00:00Z', opens: 50, asked: '2026-10-01T10:00:00Z' }, now)).toBe(false);
    expect(shouldAsk({ first: '2026-06-01T10:00:00Z', opens: 50, asked: '2026-08-01T10:00:00Z' }, now)).toBe(true);
  });
});
