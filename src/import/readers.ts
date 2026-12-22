import Papa from 'papaparse';
import type { Grid } from './mapping';
import { pdfToTable, type StatementInfo } from './pdfTable';
import { parseStructured, type StructuredResult } from './structured';

/** Decodifica il testo: prima UTF-8, poi Windows-1252 (molte banche italiane esportano così). */
export function decodeText(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/^﻿/, '');
}

export function parseCsvText(text: string): Grid {
  const res = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy', delimitersToGuess: [';', ',', '\t', '|'] });
  return res.data;
}

export class UnsupportedFileError extends Error {}

/** Legge un file scelto dall'utente e restituisce una tabella di celle. Tutto avviene sul dispositivo. */
export async function readFileToGrid(file: File): Promise<Grid> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) {
    const { readSheet } = await import('read-excel-file/browser');
    try {
      return (await readSheet(file)) as Grid;
    } catch {
      throw new UnsupportedFileError('Non riesco ad aprire questo Excel: forse è danneggiato, protetto da password o non è davvero un .xlsx. Scaricalo di nuovo dalla banca, o in formato CSV.');
    }
  }
  if (name.endsWith('.xls')) {
    throw new UnsupportedFileError(
      'Il vecchio formato .xls non è supportato. Aprilo con Excel o Fogli Google e salvalo come .xlsx o .csv.',
    );
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return parseCsvText(decodeText(bytes));
}

/** Estratto conto in PDF: la tabella si ricostruisce dalla posizione dei testi, per qualsiasi banca. */
async function readPdf(bytes: Uint8Array): Promise<{ grid: Grid; statement: StatementInfo }> {
  const { readPdfPages, PdfPasswordError } = await import('./pdf');
  let pages;
  try {
    pages = await readPdfPages(bytes);
  } catch (e) {
    throw new UnsupportedFileError(e instanceof PdfPasswordError
      ? 'Questo PDF è protetto da password: aprilo, salvane una copia senza password (Stampa › Salva come PDF) e importa quella.'
      : 'Non riesco ad aprire questo PDF: forse è danneggiato. Scaricalo di nuovo dalla banca.');
  }
  if (!pages.some((p) => p.length)) {
    throw new UnsupportedFileError('Questo PDF è una scansione: contiene un’immagine, non testo da leggere. Scarica l’estratto conto dal sito o dall’app della banca.');
  }
  const table = pdfToTable(pages);
  if (!table) throw new UnsupportedFileError('In questo PDF non trovo una tabella di movimenti con date e importi. Prova con la lista movimenti in CSV o Excel.');
  return { grid: table.grid, statement: { opening: table.opening, closing: table.closing } };
}

const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

export type ReadResult = { kind: 'grid'; grid: Grid; statement?: StatementInfo } | { kind: 'structured'; res: StructuredResult };

/** Come readFileToGrid, ma riconosce prima i formati standard (CAMT.053, MT940, OFX, QIF) dal contenuto. */
export async function readBankFile(file: File): Promise<ReadResult> {
  const name = file.name.toLowerCase();
  if (!/\.(xlsx|xls)$/.test(name)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    // dal contenuto, non dal nome: condiviso da un'altra app può arrivare senza estensione
    if (isPdf(bytes) || name.endsWith('.pdf')) return { kind: 'grid', ...(await readPdf(bytes)) };
    const text = decodeText(bytes);
    const res = parseStructured(text);
    if (res) return { kind: 'structured', res };
    if (/\.(xml|ofx|qfx|qif|sta|mt940|940)$/.test(name)) {
      throw new UnsupportedFileError('Non riconosco questo file come estratto conto CAMT.053, MT940, OFX o QIF. Prova a scaricare la lista movimenti in CSV o Excel.');
    }
    return { kind: 'grid', grid: nonEmpty(parseCsvText(text)) };
  }
  return { kind: 'grid', grid: nonEmpty(await readFileToGrid(file)) };
}

/** Un file senza nemmeno una cella piena non si mostra come tabella da sistemare: si dice che è vuoto. */
function nonEmpty(g: Grid): Grid {
  if (!g.some((row) => row?.some((c) => c != null && String(c).replace(/[;,\t|\s]/g, '') !== ''))) {
    throw new UnsupportedFileError('Il file è vuoto: scarica di nuovo la lista movimenti dalla banca.');
  }
  return g;
}
