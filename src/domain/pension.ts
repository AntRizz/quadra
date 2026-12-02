// Dettaglio del fondo pensione come nell'area riservata dei fondi : da dove viene la posizione
// (aderente, azienda, TFR, rendimento), versamenti lordi, spese e netto, ripartizione tra azioni e obbligazioni.
// Si copia dal rendiconto; si tiene nei meta del database (viaggia con il backup, non cambia lo schema).
import type { Db } from '../db/database';
import { setValuation } from './investRepo';
import { setBalanceOn } from './repo';

export interface PensionStatement {
  date: string; // data del riepilogo (es. 2026-10-30)
  aderente_cents: number;
  azienda_cents: number;
  tfr_cents: number;
  rendimento_cents: number;
  trasferimenti_cents: number;
  anticipi_cents: number;
  riscatti_cents: number;
  rita_cents: number;
  lordo_versamenti_cents: number | null;
  spese_cents: number | null;
  /** quota in azioni (0–100); il resto è obbligazionario */
  azioni_pct: number | null;
}

const key = (accountId: number) => `pension_${accountId}`;

export function pensionStatements(db: Db, accountId: number): PensionStatement[] {
  try {
    const v = JSON.parse(db.getMeta(key(accountId)) ?? '[]') as PensionStatement[];
    return v.sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

export function positionTotal(s: PensionStatement): number {
  return s.aderente_cents + s.azienda_cents + s.tfr_cents + s.rendimento_cents + s.trasferimenti_cents - s.anticipi_cents - s.riscatti_cents - s.rita_cents;
}

export function netContributions(s: PensionStatement): number | null {
  return s.lordo_versamenti_cents == null ? null : s.lordo_versamenti_cents - (s.spese_cents ?? 0);
}

/** Salva un riepilogo (sostituisce quello della stessa data) e aggiorna valore e versato del conto. */
export function savePensionStatement(db: Db, accountId: number, s: PensionStatement) {
  const all = pensionStatements(db, accountId).filter((x) => x.date !== s.date);
  all.push(s);
  db.setMeta(key(accountId), JSON.stringify(all));
  setValuation(db, accountId, s.date, positionTotal(s));
  const paid = s.lordo_versamenti_cents ?? s.aderente_cents + s.azienda_cents + s.tfr_cents;
  setBalanceOn(db, accountId, s.date, paid);
}

export function deletePensionStatement(db: Db, accountId: number, date: string) {
  db.setMeta(key(accountId), JSON.stringify(pensionStatements(db, accountId).filter((x) => x.date !== date)));
}
