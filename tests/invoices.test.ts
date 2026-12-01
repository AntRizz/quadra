import { describe, expect, it, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as fpa from '../src/domain/fatturapa';
import * as inv from '../src/domain/invoices';
import * as tax from '../src/domain/tax';
import { saveBusinessProfile, type BusinessProfile } from '../src/domain/business';

// Solo dati inventati: partite IVA, nomi e importi di fantasia.
const fx = (n: string) => new Uint8Array(readFileSync(join(__dirname, 'fixtures', n)));
const MY_VAT = '01234567890';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

function setup(p: Partial<BusinessProfile> = {}) {
  const db = Db.create(SQL);
  saveBusinessProfile(db, { name: 'Impresa di prova', regime: 'agri_ordinario', inps: 'cd_iap', vat_number: MY_VAT, vat_period: 'trimestrale', ...p });
  const acc = repo.createAccount(db, { name: 'Conto impresa', kind: 'conto', opening_balance_cents: 0, scope: 'impresa' });
  return { db, acc };
}

describe('lettura fatture elettroniche', () => {
  it('xml semplice, nomi composti, entità, più aliquote', async () => {
    const [a] = await fpa.readInvoiceFile('fattura-emessa.xml', fx('fattura-emessa.xml'));
    expect(a.error).toBeUndefined();
    const f = a.invoices[0];
    expect(f).toMatchObject({ doc_type: 'TD01', number: '12/2026', date: '2026-09-20', taxable_cents: 300000, vat_cents: 30000, total_cents: 330000 });
    expect(f.buyer.name).toBe('Cantina Sociale Inventata & C.');
    expect(f.description).toBe('Uve da vino rosse, q.li 50');
    expect(f.due_dates).toEqual([{ date: '2026-10-20', cents: 330000 }]);
    const [b] = await fpa.readInvoiceFile('r.xml', fx('fattura-ricevuta.xml'));
    expect(b.invoices[0].buyer.name).toBe('Mario Esempio');
    expect(b.invoices[0].lines.map((l) => [l.rate, l.vat_cents])).toEqual([[4, 2000], [22, 2200]]);
    expect(b.invoices[0].total_cents).toBe(64200);
  });

  it('p7m firmato e zip con più file', async () => {
    const [p] = await fpa.readInvoiceFile('nota-credito.xml.p7m', fx('nota-credito.xml.p7m'));
    expect(p.error).toBeUndefined();
    expect(p.invoices[0]).toMatchObject({ doc_type: 'TD04', number: 'NC1/2026', taxable_cents: 30000, vat_cents: 3000 });
    const z = await fpa.readInvoiceFile('lotto.zip', fx('lotto.zip'));
    expect(z.map((r) => r.invoices[0]?.number)).toEqual(['A-881', 'NC1/2026']);
    const bad = await fpa.readInvoiceFile('x.xml', new TextEncoder().encode('<ciao/>'));
    expect(bad[0].error).toBeTruthy();
  });

  it('partita IVA da indovinare', async () => {
    const all = [...(await fpa.readInvoiceFile('a', fx('fattura-emessa.xml'))), ...(await fpa.readInvoiceFile('b', fx('lotto.zip')))].flatMap((r) => r.invoices);
    expect(inv.guessMyVat(all)).toBe(MY_VAT);
  });
});

describe('archivio fatture e pagamenti', () => {
  it('import, doppioni, note di credito, collegamento ai pagamenti, scadenze', async () => {
    const { db, acc } = setup();
    repo.addTransaction(db, { account_id: acc, date: '2026-09-03', amount_cents: -64200, description: 'BONIFICO CONSORZIO', category_id: null, notes: null });
    const files = [...(await fpa.readInvoiceFile('a', fx('fattura-emessa.xml'))), ...(await fpa.readInvoiceFile('b', fx('lotto.zip')))];
    const r = inv.importInvoices(db, files.flatMap((f) => f.invoices));
    expect(r).toMatchObject({ added: 3, duplicates: 0, matched: 1 });
    expect(inv.importInvoices(db, files.flatMap((f) => f.invoices)).duplicates).toBe(3);
    const nc = inv.listInvoices(db).find((i) => i.doc_type === 'TD04')!;
    expect([nc.direction, nc.taxable_cents, nc.total_cents]).toEqual(['emessa', -30000, -33000]);
    const open = inv.openItems(db, '2026-10-25');
    expect(open.map((o) => [o.invoice.number, o.amount_cents, o.days])).toEqual([['NC1/2026', -33000, -5], ['12/2026', 330000, -5]]);
    // incasso arrivato dopo: collegamento automatico
    repo.addTransaction(db, { account_id: acc, date: '2026-10-22', amount_cents: 330000, description: 'BONIFICO CANTINA', category_id: null, notes: null });
    expect(inv.matchPayments(db)).toBe(1);
    expect(inv.openTotals(inv.openItems(db, '2026-10-25')).receivable).toBe(-33000); // resta da rimborsare la nota di credito
  });
});

describe('IVA e soglie', () => {
  it('liquidazione trimestrale ordinaria con interessi e riporto del credito', async () => {
    const { db } = setup();
    const files = [...(await fpa.readInvoiceFile('a', fx('fattura-emessa.xml'))), ...(await fpa.readInvoiceFile('b', fx('lotto.zip')))];
    inv.importInvoices(db, files.flatMap((f) => f.invoices));
    const rows = tax.vatLiquidation(db, 2026)!;
    const q3 = rows.find((x) => x.key === '2026-T3')!;
    // vendite 300 − 30 (nota di credito) = 270; acquisti 42
    expect([q3.sales_vat, q3.purchase_vat]).toEqual([27000, 4200]);
    expect(q3.interest).toBe(228);
    expect(q3.pay).toBe(22800 + 228);
    expect(q3.due).toBe('2026-11-16');
  });

  it('regime speciale agricolo: detrazione forfettaria con la percentuale di compensazione', async () => {
    const { db } = setup({ regime: 'agri_art34', comp_rate: 7.3 });
    inv.importInvoices(db, (await fpa.readInvoiceFile('a', fx('fattura-emessa.xml')))[0].invoices);
    const q3 = tax.vatLiquidation(db, 2026)!.find((x) => x.key === '2026-T3')!;
    expect([q3.sales_vat, q3.purchase_vat]).toEqual([30000, 21900]);
    expect(q3.pay).toBe(8100 + 81);
  });

  it('nessuna IVA per forfettario ed esonero; soglia dei 7.000 €', async () => {
    const { db } = setup({ regime: 'agri_esonero' });
    expect(tax.vatLiquidation(db, 2026)).toBeNull();
    inv.importInvoices(db, (await fpa.readInvoiceFile('a', fx('fattura-emessa.xml')))[0].invoices);
    expect(tax.thresholds(db, '2026-11-26')).toEqual([]);
    const big = (await fpa.readInvoiceFile('a', fx('fattura-emessa.xml')))[0].invoices[0];
    inv.importInvoices(db, [{ ...big, number: '13/2026', taxable_cents: 450000 }]);
    expect(tax.thresholds(db, '2026-11-26')[0].level).toBe('rosso');
  });

  it('scadenze nei giorni feriali', () => {
    expect(tax.workingDay('2026-05-16')).toBe('2026-05-18'); // sabato
    expect(tax.vatPeriods(2026, 'mensile')[6].due).toBe('2026-08-20');
  });
});

describe('stime di imposte e contributi', () => {
  it('IRPEF 2026 e detrazione', () => {
    expect(tax.irpef(30000_00, 2026)).toBe(6440_00 + 660_00);
    expect(tax.detrazioneAutonomi(5000_00)).toBe(1265_00);
  });

  it('forfettario commerciante con riduzione del 35%', () => {
    const p: BusinessProfile = { name: 'x', regime: 'forfettario', inps: 'commercianti', coefficient: 0.4, riduzione35: true, start_year: 2018 };
    const e = tax.estimate(p, 2026, 60000_00, 0);
    expect(e.income).toBe(24000_00);
    const fixed = Math.round(4611_64 * 0.65);
    const variable = Math.round((24000_00 - 18808_00) * 0.2448 * 0.65);
    expect(e.contributions.total).toBe(fixed + variable);
    expect(e.tax).toBe(Math.round((24000_00 - fixed - variable) * 0.15));
  });

  it('forfettario in avvio al 5%, gestione separata', () => {
    const e = tax.estimate({ name: 'x', regime: 'forfettario', inps: 'gestione_separata', coefficient: 0.78, start_year: 2024 }, 2026, 30000_00, 0);
    expect(e.contributions.total).toBe(Math.round(23400_00 * 0.2607));
    expect(e.rate_label).toContain('5%');
  });

  it('agricolo CD/IAP: esenzione fino a 10.000 €', () => {
    const p: BusinessProfile = { name: 'x', regime: 'agri_art34', inps: 'cd_iap', rendita_dominicale_cents: 2000_00, rendita_agraria_cents: 1500_00, inps_annual_cents: 3000_00 };
    const e = tax.estimate(p, 2026, 0, 0);
    expect(e.income).toBe(Math.round((2000_00 * 1.8 + 1500_00 * 1.7) * 1.3));
    expect(e.taxable).toBe(0);
    expect(e.total).toBe(3000_00);
  });

  it('calendario F24 con rate INPS e acconti', () => {
    const { db } = setup({ regime: 'semplificato', inps: 'artigiani', prev_tax_cents: 5000_00 });
    const items = tax.f24Schedule(db, 2026, '2026-11-26');
    expect(items.find((i) => i.title.includes('1ª rata fissa'))!.date).toBe('2026-05-18');
    expect(items.filter((i) => i.kind === 'imposte' && i.title.includes('acconto')).map((i) => i.cents)).toEqual([2000_00, 3000_00]);
  });
});

describe('fattura e nota di credito pagate insieme', () => {
  it('un bonifico al netto chiude entrambe', async () => {
    const { db, acc } = setup();
    const files = [...(await fpa.readInvoiceFile('a', fx('fattura-emessa.xml'))), ...(await fpa.readInvoiceFile('b', fx('nota-credito.xml.p7m')))];
    inv.importInvoices(db, files.flatMap((f) => f.invoices));
    repo.addTransaction(db, { account_id: acc, date: '2026-10-19', amount_cents: 297000, description: 'BONIFICO CANTINA', category_id: null, notes: null });
    expect(inv.matchPayments(db)).toBe(2);
    expect(inv.openItems(db, '2026-10-25')).toHaveLength(0);
  });
});

describe('salvadanaio delle tasse', () => {
  it('quota nell’app: cifra mensile dalla scadenza più stringente', () => {
    const { db } = setup({ regime: 'forfettario', inps: 'artigiani', coefficient: 0.67, start_year: 2015 });
    const s0 = tax.reserveStatus(db, '2026-04-01')!;
    expect(s0.next!.title).toContain('1ª rata fissa');
    // prima rata il 18/05: circa 1.130 € in 1,5 mesi
    expect(s0.monthly).toBeGreaterThan(70000);
    tax.addReserveMove(db, 200000, '2026-04-01');
    const s1 = tax.reserveStatus(db, '2026-04-01')!;
    expect(s1.balance).toBe(200000);
    expect(s1.shortfall_next).toBe(0);
    expect(s1.monthly).toBeLessThan(s0.monthly);
  });

  it('quota impegnata sul conto dell’impresa', () => {
    const { db, acc } = setup({ regime: 'forfettario', inps: 'artigiani', coefficient: 0.67, start_year: 2015 });
    repo.addTransaction(db, { account_id: acc, date: '2026-05-01', amount_cents: 500000, description: 'Incasso', category_id: null, notes: null });
    tax.addReserveMove(db, 150000, '2026-05-02');
    const s = tax.reserveStatus(db, '2026-05-10')!;
    expect([s.balance, s.business_liquid, s.free, s.level]).toEqual([150000, 500000, 350000, 'ok']);
  });
});
