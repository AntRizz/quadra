// Estratti conto in PDF: tabelle di impaginazioni diverse, ricostruite dalla posizione dei testi. Dati inventati.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, detectMapping, fileBalance, refineMapping } from '../src/import/mapping';
import { pdfToTable, statementCheck, type PdfPage } from '../src/import/pdfTable';
import { readBankFile } from '../src/import/readers';

const H = 8;
/** Una riga di pagina: [x, testo] a sinistra, [x, testo, 'r'] allineato a destra su x. Larghezza: 4 punti a carattere. */
type C = [number, string] | [number, string, 'r'];
const page = (rows: [number, ...C[]][]): PdfPage =>
  rows.flatMap(([y, ...cells]) => cells.map(([x, s, a]) => ({ s, x: a === 'r' ? x - s.length * 4 : x, y, w: s.length * 4, h: H })));

function read(pages: PdfPage[]) {
  const t = pdfToTable(pages)!;
  const p = applyMapping(t.grid, refineMapping(t.grid, detectMapping(t.grid)!));
  return { t, p, list: p.rows.map((r) => [r.date, r.amount_cents, r.description]), check: statementCheck(t, p.rows) };
}

describe('tabelle dei PDF', () => {
  it('Dare e Avere con intestazione su due righe, descrizione che va a capo, saldi e totali', () => {
    const { list, check, t, p } = read([page([
      [20, [30, 'Conto 0001 Mario Rossi']],
      [40, [30, 'Saldo iniziale al 01/10/2026'], [300, '1.000,00', 'r']],
      [60, [30, 'Data'], [90, 'Data'], [180, 'Dare'], [250, 'Avere'], [300, 'Descrizione']],
      [70, [30, 'contabile'], [90, 'valuta']],
      [90, [30, '01/10/2026'], [90, '02/10/2026'], [200, '12,50', 'r'], [300, 'PAGAMENTO POS BAR DEL']],
      [100, [300, '30/09/2026 ORE 10:30 CARTA *1']],
      [116, [30, '03/10/2026'], [90, '03/10/2026'], [272, '1.500,00', 'r'], [300, 'STIPENDIO']],
      [136, [30, 'Totale movimenti'], [200, '12,50', 'r'], [272, '1.500,00', 'r']],
      [150, [30, 'Saldo finale al 31/10/2026'], [300, '2.487,50', 'r']],
      [170, [30, 'Pagina 1 di 1']],
    ])]);
    expect(list).toEqual([
      ['2026-10-01', -1250, 'PAGAMENTO POS BAR DEL 30/09/2026 ORE 10:30 CARTA *1'],
      ['2026-10-03', 150000, 'STIPENDIO'],
    ]);
    expect(check).toEqual({ ok: true, diff: 0 });
    expect(fileBalance(t.grid, detectMapping(t.grid)!, p.rows)?.balance_cents).toBe(248750);
  });

  it('se manca una riga lo dice e non usa il saldo del documento', () => {
    const { check, t, p } = read([page([
      [20, [30, 'Saldo iniziale 100,00']],
      [30, [30, 'Saldo finale 50,00']],
      [50, [30, 'Data'], [100, 'Descrizione'], [300, 'Importo']],
      [70, [30, '01/10/2026'], [100, 'SPESA'], [328, '-20,00', 'r']],
    ])]);
    expect(check).toEqual({ ok: false, diff: -3000 });
    expect(fileBalance(t.grid, detectMapping(t.grid)!, p.rows)).toBeNull();
  });

  it('una riga con la data ma senza importo leggibile risulta non importata, non sparisce', () => {
    const { p } = read([page([
      [50, [30, 'Data'], [100, 'Descrizione'], [300, 'Importo']],
      [70, [30, '01/10/2026'], [100, 'SPESA'], [328, '-20,00', 'r']],
      [90, [30, '02/10/2026'], [100, 'ILLEGGIBILE'], [328, '-2O,0', 'r']],
    ])]);
    expect(p.rows).toHaveLength(1);
    expect(p.skipped).toHaveLength(1);
  });

  it('data e importo a metà altezza della descrizione', () => {
    const { list } = read([page([
      [50, [30, 'Data'], [100, 'Descrizione'], [300, 'Importo']],
      [66, [100, 'BONIFICO DA']],
      [71, [30, '01/10/2026'], [328, '20,00', 'r']],
      [76, [100, 'MARIO BIANCHI']],
      [92, [100, 'PAGAMENTO POS']],
      [97, [30, '02/10/2026'], [328, '-5,00', 'r']],
      [102, [100, 'FARMACIA']],
    ])]);
    expect(list).toEqual([['2026-10-01', 2000, 'BONIFICO DA MARIO BIANCHI'], ['2026-10-02', -500, 'PAGAMENTO POS FARMACIA']]);
  });

  it('senza intestazione e senza anno: l’anno viene dal documento, anche a cavallo di Capodanno', () => {
    const { list } = read([page([
      [20, [30, 'Lista movimenti del 10/01/2026']],
      [40, [30, '28/12'], [100, 'REGALI'], [328, '-30,00', 'r']],
      [52, [30, '05/01'], [100, 'BAR'], [328, '-3,00', 'r']],
    ])]);
    expect(list).toEqual([['2025-12-28', -3000, 'REGALI'], ['2026-01-05', -300, 'BAR']]);
  });

  it('più movimenti sotto la stessa data, anche sulla pagina dopo', () => {
    const { list } = read([
      page([[40, [30, '12 dicembre 2026']], [60, [30, 'Bar Uno'], [328, '-3,00 €', 'r']], [80, [30, 'Rimborso'], [328, '10,00 €', 'r']]]),
      page([[40, [30, 'Edicola'], [328, '-2,00 €', 'r']]]),
    ]);
    expect(list).toEqual([['2026-12-12', -300, 'Bar Uno'], ['2026-12-12', 1000, 'Rimborso'], ['2026-12-12', -200, 'Edicola']]);
  });

  it('segno in una colonna a parte (D/A) e segno ricavato dal saldo progressivo', () => {
    const sign = read([page([
      [50, [30, 'Data'], [100, 'Descrizione'], [300, 'Importo'], [345, 'Segno']],
      [70, [30, '01/10/2026'], [100, 'SPESA'], [328, '20,00', 'r'], [350, 'D']],
      [85, [30, '02/10/2026'], [100, 'ENTRATA'], [328, '30,00', 'r'], [350, 'A']],
    ])]);
    expect(sign.list.map((r) => r[1])).toEqual([-2000, 3000]);
    const saldo = read([page([
      [50, [30, 'Data'], [100, 'Descrizione'], [300, 'Importo'], [400, 'Saldo']],
      [70, [30, '01/10/2026'], [100, 'PAGAMENTO POS'], [328, '20,00', 'r'], [420, '80,00', 'r']],
      [85, [30, '02/10/2026'], [100, 'ENTRATA'], [328, '30,00', 'r'], [420, '110,00', 'r']],
      [100, [30, '03/10/2026'], [100, 'ALTRO'], [328, '10,00', 'r'], [420, '100,00', 'r']],
    ])]);
    expect(saldo.list.map((r) => r[1])).toEqual([-2000, 3000, -1000]);
  });

  it('formato inglese, date con il mese in lettere, estratto a larghezza fissa', () => {
    const en = read([page([
      [50, [30, 'Date'], [100, 'Description'], [290, 'Money out'], [350, 'Money in'], [420, 'Balance']],
      [70, [30, 'Oct 1, 2026'], [100, 'Shop'], [290, '€1,012.50'], [420, '€987.50']],
      [85, [30, 'Oct 2, 2026'], [100, 'Refund'], [350, '€12.50'], [420, '€1,000.00']],
    ])]);
    expect(en.list).toEqual([['2026-10-01', -101250, 'Shop'], ['2026-10-02', 1250, 'Refund']]);
    const mono = read([page([
      [50, [30, 'DATA        VALUTA      DESCRIZIONE             DARE       AVERE']],
      [60, [30, '01/10/2026  01/10/2026  CANONE                  2,00            ']],
      [70, [30, '02/10/2026  02/10/2026  INTERESSI                           1,00']],
    ])]);
    expect(mono.list).toEqual([['2026-10-01', -200, 'CANONE'], ['2026-10-02', 100, 'INTERESSI']]);
  });

  it('un documento senza movimenti non diventa una tabella', () => {
    expect(pdfToTable([page([[20, [30, 'Contratto del 01/10/2026']], [40, [30, 'Il canone è di 5,00 euro al mese']]])])).toBeNull();
  });
});

describe('file PDF', () => {
  const bytes = readFileSync('tests/fixtures/prova-movimenti.pdf');

  it('legge un PDF vero, anche se arriva senza estensione', async () => {
    for (const name of ['prova.pdf', 'documento']) {
      const res = await readBankFile(new File([bytes], name));
      if (res.kind !== 'grid' || !res.statement) throw new Error('atteso un PDF');
      const { rows } = applyMapping(res.grid, detectMapping(res.grid)!);
      expect(rows.map((r) => r.amount_cents)).toEqual([25000, -3240, -5000, -112000, 150000]);
      expect(rows[1].description).toBe('PAGAMENTO POS SUPERMERCATO ESEMPIO VIA DELLE PROVE 1 CARTA *0000 DEL 04/11/2026 ORE 18:20');
      expect(statementCheck(res.statement, rows)).toEqual({ ok: true, diff: 0 });
    }
  });

  it('spiega perché non lo legge: scansione, password, file rovinato', async () => {
    const { jsPDF } = await import('jspdf');
    const blank = new jsPDF();
    blank.rect(10, 10, 50, 50);
    await expect(readBankFile(new File([blank.output('arraybuffer')], 'a.pdf'))).rejects.toThrow(/scansione/);
    const locked = new jsPDF({ encryption: { userPassword: 'prova', ownerPassword: 'x' } });
    locked.text('01/10/2026 SPESA 1,00', 10, 10);
    await expect(readBankFile(new File([locked.output('arraybuffer')], 'b.pdf'))).rejects.toThrow(/password/);
    await expect(readBankFile(new File(['%PDF-1.7 rovinato'], 'c.pdf'))).rejects.toThrow(/danneggiato/);
  });
});
