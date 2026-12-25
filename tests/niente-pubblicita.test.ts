import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('niente pubblicità né acquisti in app (PUB-01)', () => {
  it('nessuna libreria pubblicitaria o di acquisto tra le dipendenze', () => {
    for (const p of ['package.json', 'package-lock.json', 'android/app/build.gradle', 'android/app/capacitor.build.gradle', 'android/capacitor.settings.gradle']) {
      expect(read(p), p).not.toMatch(/admob|play-services-ads|user-messaging-platform|billingclient|cordova-plugin-purchase/i);
    }
  });
  it('il manifest non dichiara AdMob e toglie il permesso dell’ID pubblicità', () => {
    const m = read('android/app/src/main/AndroidManifest.xml');
    expect(m).not.toContain('com.google.android.gms.ads.APPLICATION_ID');
    expect(m).toMatch(/permission\.AD_ID" tools:node="remove"/);
  });
});
