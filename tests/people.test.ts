import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as plan from '../src/domain/planRepo';
import * as people from '../src/domain/peopleRepo';
import { parseCsvText } from '../src/import/readers';
import { applyMapping, detectMapping } from '../src/import/mapping';
import { monthlyFlows } from '../src/domain/reports';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

function importCsv(db: Db, account: number, csv: string): number[] {
  const g = parseCsvText(csv);
  const s = repo.importRows(db, account, applyMapping(g, detectMapping(g)!).rows, 'f.csv');
  return db.all<{ id: number }>('SELECT id FROM transactions WHERE import_batch_id = ?', [s.batchId]).map((r) => r.id);
}

describe('prestiti tra persone', () => {
  it('prestito dal movimento, restituzioni riconosciute dal nome, saldo e patrimonio', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Conto', kind: 'conto' });
    const [out] = importCsv(db, a, 'Data;Descrizione;Importo\n02/11/2026;BONIFICO A FAVORE DI ROSSI MARIO;-300,00\n');
    const id = people.savePersonLoan(db, { person: 'Mario Rossi', direction: 'dato', amount_cents: 30000, date: '2026-11-02', due_date: '2026-12-31', note: null }, undefined, out);
    // il movimento d'origine non è più una spesa
    expect(monthlyFlows(db, ['2026-11'])[0]?.expense_cents ?? 0).toBe(0);
    expect(plan.netWorth(db, '2026-11-24').credits_cents).toBe(30000);

    const ids = importCsv(db, a, 'Data;Descrizione;Importo\n10/11/2026;BONIFICO DA MARIO ROSSI restituzione;100,00\n12/11/2026;BONIFICO DA LUIGI ROSSI;100,00\n15/11/2026;STIPENDIO;1500,00\n');
    expect(people.matchPeople(db, ids)).toBe(1);
    let l = people.getPersonLoan(db, id)!;
    expect([l.repaid_cents, l.residual_cents, l.closed]).toEqual([10000, 20000, 0]);
    expect(people.peopleTotals(db)).toEqual({ credits_cents: 20000, debts_cents: 0 });

    // restituzione manuale del resto: saldato
    people.addRepayment(db, id, 20000, '2026-11-20');
    l = people.getPersonLoan(db, id)!;
    expect(l.closed).toBe(1);
    expect(people.peopleTotals(db).credits_cents).toBe(0);

    // scollegare la restituzione importata la elimina e riapre il prestito
    const tx = db.get<{ id: number }>("SELECT id FROM transactions WHERE plan_ref LIKE 'p:%:m%'")!.id;
    people.unlinkTransaction(db, tx);
    l = people.getPersonLoan(db, id)!;
    expect([l.residual_cents, l.closed]).toEqual([10000, 0]);
    expect(db.get<{ is_transfer: number }>('SELECT is_transfer FROM transactions WHERE id = ?', [tx])!.is_transfer).toBe(0);

    // eliminare il prestito libera anche il movimento d'origine
    people.deletePersonLoan(db, id);
    expect(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE plan_ref LIKE 'p:%' OR is_transfer = 1")!.n).toBe(0);
  });

  it('debito verso una persona: avviso alla scadenza e patrimonio ridotto', () => {
    const db = Db.create(SQL);
    people.savePersonLoan(db, { person: 'Anna Bianchi', direction: 'ricevuto', amount_cents: 5000, date: '2026-11-01', due_date: '2026-11-20', note: 'cena' });
    expect(plan.netWorth(db, '2026-11-24').debts_cents).toBe(5000);
    expect(plan.alerts(db, '2026-11-24').some((x) => x.text.startsWith('Devi restituire') && x.text.includes('Anna Bianchi') && x.level === 'rosso')).toBe(true);
  });

  it('nome nella descrizione: parole intere in qualunque ordine', () => {
    expect(people.nameInDescription('Mario Rossi', 'SCT DA ROSSI MARIO')).toBe(true);
    expect(people.nameInDescription('Mario Rossi', 'Mariolina Rossini')).toBe(false);
    expect(people.nameInDescription('Zoë Ferré', 'bonifico da zoe ferre')).toBe(true);
  });
});

describe('ricariche da carta propria', () => {
  it('"Ricarica di Google Pay con *1234" è un giroconto anche senza nome impostato', () => {
    const db = Db.create(SQL);
    const a = repo.createAccount(db, { name: 'Revolut', kind: 'prepagata' });
    importCsv(db, a, 'Data;Descrizione;Importo\n01/11/2026;Ricarica di Google Pay con *1234;50,00\n02/11/2026;Rimborso amico;10,00\n');
    const rows = db.all<{ description: string; is_transfer: number }>('SELECT description, is_transfer FROM transactions ORDER BY date');
    expect(rows.map((r) => r.is_transfer)).toEqual([1, 0]);
  });
});
