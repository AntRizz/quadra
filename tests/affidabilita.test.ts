import { describe, expect, it } from 'vitest';
import { notificationId, planNotifications, NOTIFY_MAX } from '../src/domain/notifyPlan';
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

describe('importi', () => {
  it('separatore delle migliaia anche sotto 10.000 €', () => {
    expect(formatCents(578000)).toBe('5.780,00 €');
    expect(formatCents(5460000)).toBe('54.600,00 €');
    expect(euro(1234.5)).toBe('1.234,50 €');
  });
});

