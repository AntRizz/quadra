import { describe, expect, it } from 'vitest';
import { ADS, TEST_BANNER_ID, adsActive, isAdUnitId } from '../src/platform/ads';

describe('pubblicità', () => {
  it('riconosce solo ID di unità AdMob validi', () => {
    expect(isAdUnitId(TEST_BANNER_ID)).toBe(true);
    expect(isAdUnitId('ca-app-pub-1234567890123456/1234567890')).toBe(true);
    expect(isAdUnitId('ca-app-pub-1234567890123456~1234567890')).toBe(false); // è un ID app, non un banner
    expect(isAdUnitId('')).toBe(false);
  });
  it('senza ID dalla build usa il banner di prova di Google', () => {
    expect(ADS.enabled).toBe(true);
    expect(ADS.bannerId).toBe(TEST_BANNER_ID);
    expect(ADS.testing).toBe(true);
  });
  it('mai pubblicità sul sito', () => {
    expect(adsActive()).toBe(false);
  });
});
