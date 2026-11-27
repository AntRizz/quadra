import { describe, expect, it } from 'vitest';
import { offlineState, TRIAL_DAYS } from '../src/platform/billing';

const DAY = 86400000;
const t0 = Date.UTC(2026, 10, 27);

describe('abbonamento: stato senza server', () => {
  it('primo avvio: prova di 30 giorni', () => {
    expect(offlineState(t0, t0, null, false)).toEqual({ state: 'trial', trialDaysLeft: TRIAL_DAYS });
  });
  it('ultimo giorno di prova e poi scadenza', () => {
    expect(offlineState(t0 + 29.5 * DAY, t0, null, false)).toEqual({ state: 'trial', trialDaysLeft: 1 });
    expect(offlineState(t0 + 30 * DAY, t0, null, false).state).toBe('lapsed');
  });
  it('abbonato: attivo anche dopo la prova', () => {
    expect(offlineState(t0 + 90 * DAY, t0, null, true).state).toBe('active');
  });
  it('Google Play non risponde: valgono 5 giorni dall’ultimo controllo riuscito', () => {
    const last = t0 + 60 * DAY;
    expect(offlineState(last + 4 * DAY, t0, last, null).state).toBe('active');
    expect(offlineState(last + 6 * DAY, t0, last, null).state).toBe('lapsed');
  });
  it('Google Play risponde "non abbonato": nessuna tolleranza', () => {
    const last = t0 + 60 * DAY;
    expect(offlineState(last + DAY, t0, last, false).state).toBe('lapsed');
  });
});
