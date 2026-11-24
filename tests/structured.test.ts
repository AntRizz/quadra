import { describe, expect, it } from 'vitest';
import { detectStructured, parseStructured } from '../src/import/structured';

// Esempi inventati (nomi e cifre di fantasia).
const CAMT = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
 <BkToCstmrStmt>
  <Stmt>
   <Id>STM-1</Id>
   <Acct><Id><IBAN>IT00X0000000000000000000000</IBAN></Id><Ccy>EUR</Ccy></Acct>
   <Bal><Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">1000.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-10-01</Dt></Dt></Bal>
   <Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">2412.35</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-10-31</Dt></Dt></Bal>
   <Ntry>
    <Amt Ccy="EUR">1500.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts>
    <BookgDt><Dt>2026-10-27</Dt></BookgDt>
    <NtryDtls><TxDtls><RltdPties><Dbtr><Nm>Ditta Esempio Srl</Nm></Dbtr></RltdPties><RmtInf><Ustrd>STIPENDIO OTTOBRE</Ustrd></RmtInf></TxDtls></NtryDtls>
   </Ntry>
   <Ntry>
    <Amt Ccy="EUR">87.65</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
    <BookgDt><Dt>2026-10-05</Dt></BookgDt>
    <NtryDtls><TxDtls><RltdPties><Cdtr><Nm>Energia &amp; Gas Fittizia</Nm></Cdtr></RltdPties><RmtInf><Ustrd>BOLLETTA</Ustrd></RmtInf></TxDtls></NtryDtls>
   </Ntry>
   <Ntry>
    <Amt Ccy="EUR">50.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>PDNG</Sts>
    <BookgDt><Dt>2026-10-30</Dt></BookgDt><AddtlNtryInf>IN SOSPESO</AddtlNtryInf>
   </Ntry>
  </Stmt>
 </BkToCstmrStmt>
</Document>`;

const OFX = `OFXHEADER:100
DATA:OFXSGML
VERSION:102

<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>EUR
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261003120000
<TRNAMT>-23.40
<NAME>SUPERMERCATO PROVA
<MEMO>Pagamento carta
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261010
<TRNAMT>200.00
<NAME>Mario Esempio
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>676.60
<DTASOF>20261031
</LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

const QIF = `!Type:Bank
D03/10/2026
T-23,40
PSupermercato Prova
^
D10/10/2026
T200,00
PMario Esempio
MRimborso cena
^
`;

describe('formati standard', () => {
  it('riconosce il formato dal contenuto', () => {
    expect(detectStructured(CAMT)).toBe('CAMT.053');
    expect(detectStructured(OFX)).toBe('OFX');
    expect(detectStructured(QIF)).toBe('QIF');
    expect(detectStructured('Data;Importo;Descrizione\n01/10/2026;-5,00;Caffè')).toBeNull();
  });

  it('CAMT.053: segni, controparte, salta le operazioni non contabilizzate, saldo di chiusura', () => {
    const r = parseStructured(CAMT)!;
    expect(r.rows.map((x) => [x.date, x.amount_cents])).toEqual([
      ['2026-10-27', 150000],
      ['2026-10-05', -8765],
    ]);
    expect(r.rows[0].description).toBe('Ditta Esempio Srl · STIPENDIO OTTOBRE');
    expect(r.rows[1].description).toBe('Energia & Gas Fittizia · BOLLETTA');
    expect(r.skipped).toHaveLength(1);
    expect(r.endBalance).toEqual({ date: '2026-10-31', balance_cents: 241235 });
    expect(r.currency).toBe('EUR');
  });

  it('OFX 1 (SGML): importi col punto, date, saldo contabile', () => {
    const r = parseStructured(OFX)!;
    expect(r.rows.map((x) => [x.date, x.amount_cents, x.description])).toEqual([
      ['2026-10-03', -2340, 'SUPERMERCATO PROVA · Pagamento carta'],
      ['2026-10-10', 20000, 'Mario Esempio'],
    ]);
    expect(r.endBalance).toEqual({ date: '2026-10-31', balance_cents: 67660 });
  });

  it('QIF: date italiane e importi con la virgola', () => {
    const r = parseStructured(QIF)!;
    expect(r.rows.map((x) => [x.date, x.amount_cents, x.description])).toEqual([
      ['2026-10-03', -2340, 'Supermercato Prova'],
      ['2026-10-10', 20000, 'Mario Esempio · Rimborso cena'],
    ]);
  });

  it('righe identiche nello stesso file restano distinte (impronta con contatore)', () => {
    const r = parseStructured(QIF + QIF.replace('!Type:Bank\n', ''))!;
    expect(new Set(r.rows.map((x) => x.import_hash)).size).toBe(4);
  });
});
