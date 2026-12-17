import { describe, expect, it } from 'vitest';
import { feedbackText, whatsappLink } from '../src/platform/support';
import { APP_VERSION } from '../src/version';

Object.assign(globalThis, { window: { screen: { width: 400, height: 800 }, innerWidth: 400, innerHeight: 800 } });

describe('feedback via WhatsApp', () => {
  it('aggiunge solo versione e dispositivo, senza numero fisso', () => {
    const t = feedbackText('  Il grafico non si vede  ', '12');
    expect(t.startsWith('Il grafico non si vede\n\n---\n')).toBe(true);
    expect(t).toContain(`Quadra ${APP_VERSION}`);
    const link = whatsappLink(t);
    expect(link.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(link.slice('https://wa.me/?text='.length))).toBe(t);
  });
});
