// Codice di recupero per quando si dimentica il PIN.
//
// Come funziona: alla prima apertura Quadra crea un codice casuale di 20 caratteri (circa 100 bit) e lo
// conserva dentro l'archivio cifrato (quindi anche nei backup). Sul telefono salva il PIN cifrato con una
// chiave ricavata dal codice (PBKDF2-SHA256). Chi ha il codice può riavere il PIN e sceglierne uno nuovo;
// senza il codice il PIN cifrato è inutile. Il codice va scritto su carta o in un gestore di password.
import { deleteLocal, getLocal, putLocal } from '../storage/idb';

const KEY = 'recovery';
const ITER = 300_000;
// niente 0/O, 1/I/L: si copia a mano senza errori
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

interface Envelope { salt: Uint8Array; iv: Uint8Array; cipher: Uint8Array; iterations: number }

export class WrongRecoveryCodeError extends Error {
  constructor() { super('Codice di recupero errato'); }
}
export class NoRecoveryError extends Error {
  constructor() { super('Su questo telefono non c’è un codice di recupero attivo'); }
}

export function generateRecoveryCode(): string {
  const b = crypto.getRandomValues(new Uint8Array(20));
  const chars = [...b].map((x) => ALPHABET[x % ALPHABET.length]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

/** Toglie spazi e trattini e passa alle maiuscole. */
export function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

async function keyFrom(code: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(normalizeCode(code)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Cifra il PIN con il codice e lo salva su questo dispositivo (sostituisce il precedente). */
export async function sealPin(pin: string, code: string): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(code, salt, ITER);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, new TextEncoder().encode(pin)));
  await putLocal(KEY, { salt, iv, cipher, iterations: ITER } satisfies Envelope);
}

export async function hasRecovery(): Promise<boolean> {
  try { return (await getLocal<Envelope>(KEY)) != null; } catch { return false; }
}

/** Dal codice di recupero al PIN. */
export async function pinFromRecovery(code: string): Promise<string> {
  const env = await getLocal<Envelope>(KEY);
  if (!env) throw new NoRecoveryError();
  const key = await keyFrom(code, env.salt, env.iterations);
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: env.iv as BufferSource }, key, env.cipher as BufferSource);
    return new TextDecoder().decode(plain);
  } catch {
    throw new WrongRecoveryCodeError();
  }
}

export function clearRecovery(): Promise<unknown> {
  return deleteLocal(KEY).catch(() => undefined);
}
