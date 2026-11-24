import Papa from 'papaparse';
import type { Grid } from './mapping';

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
    return (await readSheet(file)) as Grid;
  }
  if (name.endsWith('.xls')) {
    throw new UnsupportedFileError(
      'Il vecchio formato .xls non è supportato. Aprilo con Excel o Fogli Google e salvalo come .xlsx o .csv.',
    );
  }
  if (name.endsWith('.pdf')) {
    throw new UnsupportedFileError('I PDF non sono ancora supportati: scarica la lista movimenti in CSV o Excel.');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return parseCsvText(decodeText(bytes));
}
