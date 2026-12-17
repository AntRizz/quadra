import { describe, expect, it } from 'vitest';
import * as fisco from '../src/domain/fisco';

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
