import { describe, expect, it, beforeAll } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as fisco from '../src/domain/fisco';
import * as tax from '../src/domain/tax';
import { saveBusinessProfile } from '../src/domain/business';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

// solo dati inventati
const prop = (o: Partial<fisco.Property>) => ({ kind: 'fabbricato' as fisco.PropertyKind, cat_class: 'A/2', value_cents: 50000, rate_permille: 8.6, share_pct: 100, months: 12, exempt: 0, ...o });

describe('IMU', () => {
  it('fabbricato: rendita × 1,05 × 160, quota di possesso, acconto e saldo', () => {
    const r = fisco.imuOf(prop({ share_pct: 50 }));
    expect(r.base).toBe(8400000);
    expect(r.yearly).toBe(36120);
    expect([r.acconto, r.saldo]).toEqual([18060, 18060]);
  });
  it('terreno: dominicale × 1,25 × 135; esente se condotto da CD/IAP', () => {
    expect(fisco.imuOf(prop({ kind: 'terreno', cat_class: null, value_cents: 20000, rate_permille: 7.6 })).yearly).toBe(25650);
    expect(fisco.imuOf(prop({ kind: 'terreno', cat_class: null, value_cents: 20000, rate_permille: 7.6, exempt: 1 })).yearly).toBe(0);
  });
  it('abitazione principale: esente, salvo A/1-A/8-A/9 con detrazione di 200 €', () => {
    expect(fisco.imuOf(prop({ kind: 'abitazione_principale', rate_permille: 5 })).reason).toMatch(/esente/);
    expect(fisco.imuOf(prop({ kind: 'abitazione_principale', cat_class: 'A/1', value_cents: 200000, rate_permille: 5 })).yearly).toBe(148000);
  });
  it('moltiplicatori per categoria', () => {
    expect(['A/10', 'C/1', 'C/3', 'D/1', 'D/5', 'C/6'].map(fisco.multiplier)).toEqual([80, 55, 140, 65, 80, 160]);
  });
});

describe('IVA: corrispettivi e acconto di dicembre', () => {
  function setup() {
    const db = Db.create(SQL);
    saveBusinessProfile(db, { name: 'Prova', regime: 'semplificato', inps: 'artigiani', vat_period: 'mensile' });
    return db;
  }
  it('scorporo', () => {
    expect(fisco.scorporo(11000, 10)).toEqual({ taxable: 10000, vat: 1000 });
  });
  it('acconto: il minore tra storico (88%) e analitico, scalato da dicembre', () => {
    const db = setup();
    fisco.saveReceipt(db, { date: '2025-12-10', gross_cents: 1100000, vat_rate: 10, notes: null }); // IVA dic 2025: 1.000
    fisco.saveReceipt(db, { date: '2026-12-05', gross_cents: 550000, vat_rate: 10, notes: null }); // fino al 20/12: 500
    fisco.saveReceipt(db, { date: '2026-12-22', gross_cents: 110000, vat_rate: 10, notes: null });
    const a = tax.accontoIva(db, 2026)!;
    expect([a.storico, a.analitico, a.amount, a.method]).toEqual([88000, 50000, 50000, 'analitico']);
    expect(a.due).toBe('2026-12-28'); // il 27 è domenica
    const dic = tax.vatLiquidation(db, 2026)!.at(-1)!;
    expect([dic.sales_vat, dic.acconto, dic.pay]).toEqual([60000, 50000, 10000]);
    const f24 = tax.f24Schedule(db, 2026, '2026-11-26');
    expect(f24.find((f) => f.title === 'IVA: acconto 2026')!.cents).toBe(50000);
  });
  it('sotto 103,29 € l’acconto non si versa', () => {
    const db = setup();
    fisco.saveReceipt(db, { date: '2026-12-05', gross_cents: 55000, vat_rate: 10, notes: null });
    expect(tax.accontoIva(db, 2026)!.amount).toBe(0);
  });
});

describe('saldo delle imposte', () => {
  it('saldo dell’anno prima = imposta − acconti versati', () => {
    const db = Db.create(SQL);
    saveBusinessProfile(db, { name: 'Prova', regime: 'forfettario', inps: 'artigiani', prev_tax_cents: 100000, prev_acconti_cents: 60000 });
    const f24 = tax.f24Schedule(db, 2026, '2026-03-01');
    expect(f24.find((f) => f.title === 'Imposte: saldo 2025')!.cents).toBe(40000);
    expect(f24.find((f) => f.title === 'Imposte: 1° acconto 2026')!.cents).toBe(40000);
  });
});
