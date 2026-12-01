import { describe, expect, it } from 'vitest';
import { notificationId, planNotifications, NOTIFY_MAX } from '../src/domain/notifyPlan';
import { trialStart, offlineState } from '../src/platform/billing';
import { euro, formatCents } from '../src/domain/money';

describe('notifiche delle scadenze', () => {
  const now = new Date(2026, 10, 27, 10, 0); // 27/11/2026 ore 10
  it('3 giorni prima alle 9 e il giorno stesso alle 8:30, senza importi', () => {
    const n = planNotifications([{ key: 'r1', date: '2026-12-16', title: 'F24 · IMU saldo', source: 'fisco' }], now);
    expect(n).toHaveLength(2);
    expect(n[0].at).toEqual(new Date(2026, 11, 13, 9, 0));
    expect(n[0].body).toBe('F24 · IMU saldo: tra 3 giorni');
    expect(n[1].at).toEqual(new Date(2026, 11, 16, 8, 30));
    expect(n[1].title).toBe('Tasse');
    expect(n.every((x) => !/€/.test(x.body))).toBe(true);
  });
  it('salta gli orari già passati', () => {
    const n = planNotifications([{ key: 'r2', date: '2026-11-28', title: 'Affitto', source: 'scadenza' }], now);
    expect(n.map((x) => x.body)).toEqual(['Affitto: oggi']);
    expect(planNotifications([{ key: 'r3', date: '2026-11-27', title: 'Ieri', source: 'scadenza' }], now)).toEqual([]);
  });
  it('id stabili e diversi, al massimo NOTIFY_MAX notifiche in ordine di tempo', () => {
    expect(notificationId('a|3')).toBe(notificationId('a|3'));
    expect(notificationId('a|3')).not.toBe(notificationId('a|0'));
    expect(notificationId('x')).toBeGreaterThan(0);
    const many = Array.from({ length: 100 }, (_, i) => ({ key: `k${i}`, date: `2027-01-${String((i % 28) + 1).padStart(2, '0')}`, title: 't', source: 'rata' as const }));
    const n = planNotifications(many, now);
    expect(n).toHaveLength(NOTIFY_MAX);
    for (let i = 1; i < n.length; i++) expect(n[i].at.getTime()).toBeGreaterThanOrEqual(n[i - 1].at.getTime());
  });
});

describe('prova gratuita', () => {
  const DAY = 86400000;
  it('vale la data più vecchia tra telefono e archivio', () => {
    expect(trialStart(null, null, 1000)).toBe(1000);
    expect(trialStart(5000, null, 9000)).toBe(5000);
    expect(trialStart(9000, 3000, 9999)).toBe(3000);
  });
  it('reinstallare e ripristinare il backup non fa ripartire i 30 giorni', () => {
    const now = 100 * DAY;
    const first = trialStart(now /* telefono appena reinstallato */, now - 40 * DAY /* data nell'archivio */, now);
    expect(offlineState(now, first, null, false).state).toBe('lapsed');
  });
});

describe('importi', () => {
  it('separatore delle migliaia anche sotto 10.000 €', () => {
    expect(formatCents(578000)).toBe('5.780,00 €');
    expect(formatCents(5460000)).toBe('54.600,00 €');
    expect(euro(1234.5)).toBe('1.234,50 €');
  });
});

import * as tax from '../src/domain/tax';
describe('regole fiscali per anno', () => {
  it('2027 provvisorie con il 33% fino a 55.000 €', () => {
    expect(tax.irpef(60000_00, 2026)).toBe(18000_00);
    expect(tax.irpef(60000_00, 2027)).toBe(17500_00);
    expect(tax.rulesFor(2027).status).toBe('provvisorie');
    expect(tax.rulesFor(2026)).toMatchObject({ year: 2026, status: 'legge', note: null });
  });
  it('un anno senza tabella usa la più vicina e lo dice', () => {
    expect(tax.rulesFor(2024)).toMatchObject({ year: 2026, status: 'provvisorie' });
    expect(tax.rulesFor(2024).note).toContain('2026');
    expect(tax.rulesFor(2031).year).toBe(2027);
  });
});
