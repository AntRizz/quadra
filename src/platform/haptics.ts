// Vibrazioni brevi con un significato fisso, come chiedono le linee guida Apple e Material:
// selezione = cambi una scelta, fatto = salvato, avviso = stai per eliminare o c'è un problema.
// Solo nell'app Android (sul sito e su iPhone Safari non vibra nulla). Si spengono in Altro › Aspetto.
// Il plugin si usa sempre chiamandone i metodi: mai restituirlo da una Promise (vedi l'errore .then() della 1.8.1).
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isNative } from './native';

const KEY = 'quadra-haptics';

export function hapticsOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export function setHapticsOn(v: boolean) {
  try {
    localStorage.setItem(KEY, v ? '1' : '0');
  } catch {
    /* vale per questa apertura */
  }
}

const can = () => isNative() && hapticsOn();

/** Cambio di una scelta (periodo, conto, tipo). */
export function hapticSelect() {
  if (can()) void Haptics.selectionChanged().catch(() => {});
}

/** Tocco leggero: un elemento selezionato con la pressione lunga, un pannello che si apre. */
export function hapticTap() {
  if (can()) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
}

/** Azione riuscita: movimento salvato, backup fatto. */
export function hapticSuccess() {
  if (can()) void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
}

/** Attenzione: eliminazione, errore. */
export function hapticWarning() {
  if (can()) void Haptics.notification({ type: NotificationType.Warning }).catch(() => {});
}
