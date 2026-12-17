import { BiometricCancelledError, BiometricLockoutError } from '../crypto/biometric';
import { WrongPinError } from '../crypto/vault';
import { isIOS } from '../platform/ios';

/** Messaggio per un'impronta non riuscita; null se l'ha chiusa chi usa l'app (nessun errore da mostrare). */
export function bioErrorMessage(err: unknown, unlocking: boolean): string | null {
  const face = isIOS();
  const tail = unlocking ? ' o usa la password' : '';
  if (err instanceof BiometricCancelledError) {
    if (err.byUser) return null;
    return `${face ? 'Face ID non riconosciuto' : 'Impronta non letta'}: tocca il pulsante per riprovare${tail}.`;
  }
  if (err instanceof BiometricLockoutError) return `Troppi tentativi: ${face ? 'Face ID' : 'il sensore'} è bloccato per qualche secondo. Riprova tra poco${tail}.`;
  if (err instanceof WrongPinError) return `${face ? 'Face ID non è più valido' : 'L’impronta non è più valida'} (password cambiata): usa la password.`;
  return err instanceof Error ? err.message : String(err);
}
