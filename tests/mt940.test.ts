import { describe, expect, it } from 'vitest';
import { detectStructured, parseStructured } from '../src/import/structured';

// Estratto MT940 inventato (nomi e cifre di fantasia), con :86: libero e strutturato e uno storno.
const MT940 = `{1:F01BANCAITMMAXXX0000000000}{2:I940BANCAITMMXXXXN}{4:
:20:STMT-2026-11
:25:IT00X0000000000000000000000
:28C:11/1
:60F:C261031EUR1000,00
:61:2611031103D87,65NTRFNONREF//BOLL
:86:Energia e Gas Fittizia
BOLLETTA OTTOBRE
:61:2611271127C1500,00NTRFNONREF
:86:?00BONIFICO?20STIPENDIO?21 NOVEMBRE?32DITTA ESEMPIO?33 SRL
:61:2611281128RD20,00NMSCRIMBORSO
:86:Storno addebito
:62F:C261130EUR2432,35
-}`;

describe('MT940', () => {
  it('riconosce il formato dal contenuto', () => {
    expect(detectStructured(MT940)).toBe('MT940');
    expect(detectStructured('Data;Importo\n01/01/2026;10')).toBeNull();
  });
  it('legge movimenti, segni, descrizioni e saldo finale', () => {
    const r = parseStructured(MT940)!;
    expect(r.format).toBe('MT940');
    expect(r.currency).toBe('EUR');
    expect(r.rows.map((x) => [x.date, x.amount_cents])).toEqual([
      ['2026-11-03', -8765],
      ['2026-11-27', 150000],
      ['2026-11-28', 2000],
    ]);
    expect(r.rows[0].description).toBe('Energia e Gas Fittizia BOLLETTA OTTOBRE');
    expect(r.rows[1].description).toBe('DITTA ESEMPIO SRL · STIPENDIO NOVEMBRE');
    expect(r.endBalance).toEqual({ date: '2026-11-30', balance_cents: 243235 });
    expect(r.skipped).toEqual([]);
  });
});

describe('MT940 a cavallo d’anno', () => {
  it('data contabile di gennaio con valuta di dicembre', () => {
    const t = `:20:X\n:60F:C261201EUR0,00\n:61:2612310102D10,00NTRFNONREF\n:86:Canone\n:62F:D270102EUR10,00`;
    const r = parseStructured(t)!;
    expect(r.rows[0].date).toBe('2027-01-02');
    expect(r.endBalance).toEqual({ date: '2027-01-02', balance_cents: -1000 });
  });
});
