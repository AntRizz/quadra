import { isNative } from '../platform/native';
import { iosMajor, isIOS } from '../platform/ios';
// Sblocco con impronta (o volto) tramite WebAuthn con estensione PRF.
//
// Come funziona: il sensore del telefono custodisce una passkey legata a Quadra. Con l'estensione PRF
// la passkey, dopo aver verificato l'impronta, restituisce un segreto di 32 byte che non esce mai
// senza impronta. Da quel segreto si ricava (HKDF) una chiave AES che cifra il PIN. Sul telefono resta
// solo il PIN cifrato: senza impronta non si decifra. Il PIN resta comunque valido come alternativa.
// Se il telefono o il browser non supportano PRF, la funzione non si attiva (niente finta sicurezza).
//
// Nell'app Android la WebView non offre PRF: lì il PIN si cifra con una chiave del Keystore di Android che si
// usa solo dopo l'impronta (android/.../BiometricPlugin.java). Le funzioni qui sotto sono le stesse per i due casi.
import { registerPlugin } from '@capacitor/core';
import { deleteLocal, getLocal, putLocal } from '../storage/idb';

const KEY = 'biometric';
const NATIVE_KEY = 'biometric-android';

interface NativeBio {
  isAvailable(): Promise<{ available: boolean; enrolled: boolean }>;
  encrypt(o: { secret: string }): Promise<{ data: string; iv: string }>;
  decrypt(o: { data: string; iv: string }): Promise<{ secret: string }>;
  remove(): Promise<void>;
  cancel(): Promise<void>;
}
const QuadraBiometric = registerPlugin<NativeBio>('QuadraBiometric');
interface NativeRecord {
  data: string;
  iv: string;
}
const errCode = (e: unknown) => (e as { code?: string })?.code;

interface BioRecord {
  credentialId: Uint8Array;
  prfSalt: Uint8Array;
  iv: Uint8Array;
  pinCipher: Uint8Array;
}

export class BiometricUnsupportedError extends Error {}
/** Impronta non riuscita. `byUser`: chiusa da chi usa l'app (tasto «Usa il PIN», indietro): niente messaggi d'errore. */
export class BiometricCancelledError extends Error {
  constructor(message: string, readonly byUser = false) {
    super(message);
  }
}
/** Troppi tentativi: il sensore è bloccato per un po' (o fino allo sblocco del telefono). */
export class BiometricLockoutError extends Error {}

/** Traduce l'errore del plugin Android (codici in BiometricPlugin.java). */
export function nativeBioError(e: unknown): Error {
  const msg = String((e as Error)?.message ?? e);
  switch (errCode(e)) {
    case 'CANCELLED':
      return new BiometricCancelledError(msg, true);
    case 'LOCKOUT':
      return new BiometricLockoutError(msg);
    default:
      return new BiometricCancelledError(msg, false);
  }
}

const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const buf = (b: Uint8Array) => b as BufferSource;

type PrfResults = { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };

export async function biometricAvailable(): Promise<boolean> {
  if (isNative()) {
    try {
      return (await QuadraBiometric.isAvailable()).available;
    } catch {
      return false;
    }
  }
  // iPhone: Face ID/Touch ID con le passkey di iCloud restituisce il segreto PRF solo da iOS 18.
  // Prima si resta sul PIN, senza creare passkey inutili.
  if (isIOS() && iosMajor() < 18) return false;
  try {
    return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

export async function biometricEnabled(): Promise<boolean> {
  try {
    return (await getLocal<unknown>(isNative() ? NATIVE_KEY : KEY)) != null;
  } catch {
    return false;
  }
}

export async function disableBiometric(): Promise<unknown> {
  if (isNative()) {
    await QuadraBiometric.remove().catch(() => undefined);
    await deleteLocal(NATIVE_KEY).catch(() => undefined);
  }
  return deleteLocal(KEY).catch(() => undefined);
}

async function aesFromPrf(secret: ArrayBuffer): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('quadra-pin-v1') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function prfSecret(credentialId: Uint8Array, prfSalt: Uint8Array): Promise<ArrayBuffer> {
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.get({
      publicKey: {
        challenge: buf(rand(32)),
        allowCredentials: [{ type: 'public-key', id: buf(credentialId) }],
        userVerification: 'required',
        timeout: 60_000,
        extensions: { prf: { eval: { first: buf(prfSalt) } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw new BiometricCancelledError(e instanceof Error ? e.message : String(e));
  }
  const first = (cred?.getClientExtensionResults() as PrfResults | undefined)?.prf?.results?.first;
  if (!first) throw new BiometricUnsupportedError('Questo telefono non restituisce il segreto PRF.');
  return first;
}

/** Registra l'impronta e salva il PIN cifrato. Il PIN va verificato prima. */
export async function enableBiometric(pin: string): Promise<void> {
  if (isNative()) {
    if (!(await biometricAvailable())) throw new BiometricUnsupportedError('Nessuna impronta registrata nelle impostazioni del telefono.');
    try {
      const rec = await QuadraBiometric.encrypt({ secret: pin });
      await putLocal(NATIVE_KEY, rec satisfies NativeRecord);
    } catch (e) {
      if (errCode(e) === 'ERROR') throw e;
      throw nativeBioError(e);
    }
    return;
  }
  if (!(await biometricAvailable())) throw new BiometricUnsupportedError('Nessun sensore di impronta o volto disponibile.');
  const prfSalt = rand(32);
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        challenge: buf(rand(32)),
        rp: { name: 'Quadra', id: location.hostname },
        user: { id: buf(rand(16)), name: 'Quadra', displayName: 'Quadra (questo telefono)' },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60_000,
        attestation: 'none',
        extensions: { prf: { eval: { first: buf(prfSalt) } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw new BiometricCancelledError(e instanceof Error ? e.message : String(e));
  }
  if (!cred) throw new BiometricCancelledError('Registrazione annullata.');
  const ext = cred.getClientExtensionResults() as PrfResults;
  if (ext.prf?.enabled === false) throw new BiometricUnsupportedError('Il telefono non supporta l’estensione PRF.');
  const credentialId = new Uint8Array(cred.rawId);
  // Alcuni telefoni danno il segreto già alla registrazione, altri solo al primo uso.
  const secret = ext.prf?.results?.first ?? (await prfSecret(credentialId, prfSalt));
  const key = await aesFromPrf(secret);
  const iv = rand(12);
  const pinCipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(iv) }, key, new TextEncoder().encode(pin)));
  await putLocal(KEY, { credentialId, prfSalt, iv, pinCipher } satisfies BioRecord);
}

/** Attende che l'app sia visibile: la finestra dell'impronta aperta con l'app in sottofondo viene chiusa dal sistema. */
export function whenVisible(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): Promise<void> {
  if (!doc || doc.visibilityState !== 'hidden') return Promise.resolve();
  return new Promise((resolve) => {
    const on = () => {
      if (doc.visibilityState === 'hidden') return;
      doc.removeEventListener('visibilitychange', on);
      resolve();
    };
    doc.addEventListener('visibilitychange', on);
  });
}

// una sola richiesta d'impronta alla volta: chi chiede mentre è già aperta riceve lo stesso risultato
let inFlight: Promise<string> | null = null;

/** Chiede l'impronta e restituisce il PIN. */
export function pinFromBiometric(): Promise<string> {
  if (!inFlight) {
    inFlight = whenVisible()
      .then(askPin)
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

/** Chiude la finestra dell'impronta se è aperta (si è entrati con il PIN). */
export function cancelBiometric(): void {
  if (isNative() && inFlight) void QuadraBiometric.cancel().catch(() => undefined);
}

async function askPin(): Promise<string> {
  if (isNative()) {
    const rec = await getLocal<NativeRecord>(NATIVE_KEY);
    if (!rec) throw new BiometricUnsupportedError('Sblocco con impronta non attivo.');
    try {
      return (await QuadraBiometric.decrypt(rec)).secret;
    } catch (e) {
      if (errCode(e) === 'INVALID') {
        await disableBiometric();
        throw new BiometricUnsupportedError('Le impronte del telefono sono cambiate: entra con la password e riattiva l’impronta.');
      }
      throw nativeBioError(e);
    }
  }
  const rec = await getLocal<BioRecord>(KEY);
  if (!rec) throw new BiometricUnsupportedError('Sblocco con impronta non attivo.');
  const key = await aesFromPrf(await prfSecret(rec.credentialId, rec.prfSalt));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf(rec.iv) }, key, buf(rec.pinCipher));
  return new TextDecoder().decode(plain);
}
