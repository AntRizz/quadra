// Abbonamento dell'app Android con Google Play Billing (plugin cordova-plugin-purchase, nessun server).
// Abbonamento mensile che toglie la pubblicità (modello del 09/12/2026: app gratis con banner, nessun blocco).
// Se l'abbonamento scade i dati non restano in ostaggio: l'utente può sempre esportare il backup.
/// <reference types="cordova-plugin-purchase" />
import { isNative } from './native';
import type { Db } from '../db/database';

export const PRODUCT_ID = 'quadra_mensile';
export const TRIAL_DAYS = 30;
/** Se Google Play non risponde (telefono offline), l'ultimo abbonamento visto attivo vale ancora per qualche giorno. */
const GRACE_DAYS = 5;
const DAY = 86400000;
const FIRST_RUN = 'quadra-first-run';
const LAST_OK = 'quadra-sub-ok';

export type SubState = 'checking' | 'free' | 'trial' | 'active' | 'lapsed';
export interface SubStatus {
  state: SubState;
  trialDaysLeft: number;
  price: string | null;
  error: string | null;
}

const read = (k: string): number | null => {
  try {
    const v = Number(localStorage.getItem(k));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
};
const write = (k: string, v: number) => {
  try {
    localStorage.setItem(k, String(v));
  } catch {
    /* spazio non disponibile: si ricontrolla al prossimo avvio */
  }
};

/** Stato senza Google Play: prova dal primo avvio, poi ultimo abbonamento visto attivo. Funzione pura per i test. */
export function offlineState(now: number, firstRun: number, lastOk: number | null, owned: boolean | null): { state: SubState; trialDaysLeft: number } {
  const trialDaysLeft = Math.max(0, Math.ceil((firstRun + TRIAL_DAYS * DAY - now) / DAY));
  if (owned) return { state: 'active', trialDaysLeft };
  if (trialDaysLeft > 0) return { state: 'trial', trialDaysLeft };
  // owned === null: Google Play non ha risposto
  if (owned === null && lastOk != null && now - lastOk < GRACE_DAYS * DAY) return { state: 'active', trialDaysLeft };
  return { state: 'lapsed', trialDaysLeft };
}

type Listener = (s: SubStatus) => void;
const listeners = new Set<Listener>();
let status: SubStatus = { state: isNative() ? 'checking' : 'free', trialDaysLeft: TRIAL_DAYS, price: null, error: null };
let started = false;

function set(patch: Partial<SubStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l(status));
}

export function subscribe(l: Listener): () => void {
  listeners.add(l);
  l(status);
  return () => listeners.delete(l);
}

function cdv(): typeof CdvPurchase | undefined {
  return (window as unknown as { CdvPurchase?: typeof CdvPurchase }).CdvPurchase;
}

async function waitForPlugin(ms = 6000): Promise<typeof CdvPurchase | undefined> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const c = cdv();
    if (c?.store) return c;
    await new Promise((r) => setTimeout(r, 150));
  }
  return undefined;
}

let lastOwned: boolean | null = null;

function evaluate(owned: boolean | null) {
  lastOwned = owned;
  const now = Date.now();
  let first = read(FIRST_RUN);
  if (first == null) {
    first = now;
    write(FIRST_RUN, now);
  }
  if (owned) write(LAST_OK, now);
  set(offlineState(now, first, read(LAST_OK), owned));
}

/**
 * La data di inizio prova sta anche dentro l'archivio (e quindi nei backup): reinstallare l'app e ripristinare
 * i dati non fa ripartire i 30 giorni. Vale la data più vecchia tra telefono e archivio. Funzione pura per i test.
 */
export function trialStart(local: number | null, stored: number | null, now: number): number {
  const known = [local, stored].filter((v): v is number => v != null && v > 0);
  return known.length ? Math.min(...known) : now;
}

/** Da chiamare dopo lo sblocco dell'archivio. */
export function anchorTrial(db: Db): void {
  if (!isNative()) return;
  const storedRaw = Number(db.getMeta('first_run'));
  const stored = Number.isFinite(storedRaw) && storedRaw > 0 ? storedRaw : null;
  const first = trialStart(read(FIRST_RUN), stored, Date.now());
  write(FIRST_RUN, first);
  // senza notifica: non conta come modifica dell'utente
  if (stored !== first) db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', ['first_run', String(first)], false);
  if (started) evaluate(lastOwned);
}

/** Avvia il controllo dell'abbonamento (solo nell'app Android). */
export async function startBilling(): Promise<void> {
  if (!isNative() || started) return;
  started = true;
  const C = await waitForPlugin();
  if (!C) {
    evaluate(null);
    set({ error: 'Google Play non è raggiungibile.' });
    return;
  }
  const { store, ProductType, Platform } = C;
  store.register({ id: PRODUCT_ID, type: ProductType.PAID_SUBSCRIPTION, platform: Platform.GOOGLE_PLAY });
  const refresh = () => {
    const p = store.get(PRODUCT_ID, Platform.GOOGLE_PLAY);
    set({ price: p?.pricing?.price ?? null });
    evaluate(store.owned(PRODUCT_ID));
  };
  // nessun server di verifica: si accetta la ricevuta di Google Play sul telefono
  store.when().approved((t) => void t.verify()).verified((r) => void r.finish()).productUpdated(refresh).receiptUpdated(refresh);
  const errors = await store.initialize([Platform.GOOGLE_PLAY]);
  if (errors.length) {
    evaluate(null);
    set({ error: errors[0].message });
    return;
  }
  refresh();
}

export async function buy(): Promise<string | null> {
  const C = cdv();
  const offer = C?.store.get(PRODUCT_ID, C.Platform.GOOGLE_PLAY)?.getOffer();
  if (!C || !offer) return 'Abbonamento non disponibile: controlla la connessione e riprova.';
  const err = await C.store.order(offer);
  return err && err.code !== C.ErrorCode.PAYMENT_CANCELLED ? err.message : null;
}

export async function restore(): Promise<string | null> {
  const C = cdv();
  if (!C) return 'Google Play non è raggiungibile.';
  const err = await C.store.restorePurchases();
  evaluate(C.store.owned(PRODUCT_ID));
  return err?.message ?? null;
}

export async function manage(): Promise<void> {
  await cdv()?.store.manageSubscriptions();
}
