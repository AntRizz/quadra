// Richiesta di valutazione su Google Play (solo app Android), con la finestra di Google dentro l'app.
// Si chiede solo a chi usa Quadra da un po', dopo un momento riuscito (backup o import), al massimo ogni 4 mesi.
// Google decide comunque se mostrarla (ha una sua quota) e non dice se l'utente ha votato: nessun dato esce da qui.
import { isNative } from './native';

const KEY = 'quadra-review';
export const REVIEW_RULES = { minDays: 21, minOpens: 8, everyDays: 120 };

interface ReviewState {
  first: string; // primo uso (ISO)
  opens: number;
  asked: string | null; // ultima richiesta (ISO)
}

function load(): ReviewState | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as ReviewState | null;
  } catch {
    return null;
  }
}

function save(s: ReviewState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* memoria piena o bloccata: niente richiesta, nessun problema */
  }
}

/** Da chiamare a ogni apertura dell'archivio. */
export function noteOpen(now = new Date()) {
  const s = load() ?? { first: now.toISOString(), opens: 0, asked: null };
  save({ ...s, opens: s.opens + 1 });
}

const days = (from: string, now: Date) => (now.getTime() - Date.parse(from)) / 86_400_000;

/** Regola pura (provata nei test): è il momento di chiedere? */
export function shouldAsk(s: ReviewState | null, now = new Date()): boolean {
  if (!s) return false;
  if (days(s.first, now) < REVIEW_RULES.minDays || s.opens < REVIEW_RULES.minOpens) return false;
  return !s.asked || days(s.asked, now) >= REVIEW_RULES.everyDays;
}

/** Dopo un backup o un import riusciti: se è il momento, Google mostra la sua finestra di valutazione. */
export async function maybeAskReview(now = new Date()) {
  if (!isNative()) return;
  const s = load();
  if (!shouldAsk(s, now)) return;
  save({ ...s!, asked: now.toISOString() });
  try {
    const { InAppReview } = await import('@capacitor-community/in-app-review');
    await InAppReview.requestReview();
  } catch {
    /* Play Store assente o finestra non disponibile: si riprova tra 4 mesi */
  }
}
