// Cifratura dei dati con chiave derivata dal PIN.
// Formato del file cifrato (usato sia per il salvataggio locale sia per il backup):
//   "FINV1" (5 byte) | iterazioni PBKDF2 (4 byte, big endian) | salt (16 byte) | iv (12 byte) | dati AES-GCM
// Un backup protetto dalla password dei backup (più lunga del PIN) comincia con "FINP1", il resto è uguale.

const MAGIC = new TextEncoder().encode('FINV1');
const MAGIC_PW = new TextEncoder().encode('FINP1');
const SALT_LEN = 16;
const IV_LEN = 12;
export const DEFAULT_ITERATIONS = 600_000;
const HEADER_LEN = MAGIC.length + 4 + SALT_LEN + IV_LEN;

export interface VaultKey {
  key: CryptoKey;
  salt: Uint8Array;
  iterations: number;
}

export class WrongPinError extends Error {
  constructor() {
    super('Password errata o file danneggiato');
  }
}

export class NotAVaultError extends Error {
  constructor() {
    super('Il file non è un archivio di questa app');
  }
}

function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export async function deriveKey(
  pin: string,
  salt: Uint8Array = randomBytes(SALT_LEN),
  iterations = DEFAULT_ITERATIONS,
): Promise<VaultKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { key, salt, iterations };
}

export async function encrypt(vk: VaultKey, plain: Uint8Array, password = false): Promise<Uint8Array> {
  const iv = randomBytes(IV_LEN);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, vk.key, plain as BufferSource),
  );
  const out = new Uint8Array(HEADER_LEN + cipher.length);
  out.set(password ? MAGIC_PW : MAGIC, 0);
  new DataView(out.buffer).setUint32(MAGIC.length, vk.iterations);
  out.set(vk.salt, MAGIC.length + 4);
  out.set(iv, MAGIC.length + 4 + SALT_LEN);
  out.set(cipher, HEADER_LEN);
  return out;
}

/** Il file è un backup protetto dalla password dei backup (non dal PIN)? */
export function isPasswordBackup(blob: Uint8Array): boolean {
  return blob.length >= HEADER_LEN && MAGIC_PW.every((b, i) => blob[i] === b);
}

export function readHeader(blob: Uint8Array): { salt: Uint8Array; iterations: number; iv: Uint8Array } {
  if (blob.length < HEADER_LEN || !(MAGIC.every((b, i) => blob[i] === b) || isPasswordBackup(blob))) throw new NotAVaultError();
  const iterations = new DataView(blob.buffer, blob.byteOffset).getUint32(MAGIC.length);
  const salt = blob.slice(MAGIC.length + 4, MAGIC.length + 4 + SALT_LEN);
  const iv = blob.slice(MAGIC.length + 4 + SALT_LEN, HEADER_LEN);
  return { salt, iterations, iv };
}

/** Decifra con un PIN: restituisce i dati in chiaro e la chiave da riusare per i salvataggi successivi. */
export async function decryptWithPin(pin: string, blob: Uint8Array): Promise<{ plain: Uint8Array; vk: VaultKey }> {
  const { salt, iterations } = readHeader(blob);
  const vk = await deriveKey(pin, salt, iterations);
  return { plain: await decrypt(vk, blob), vk };
}

export async function decrypt(vk: VaultKey, blob: Uint8Array): Promise<Uint8Array> {
  const { iv } = readHeader(blob);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      vk.key,
      blob.subarray(HEADER_LEN) as BufferSource,
    );
    return new Uint8Array(plain);
  } catch {
    throw new WrongPinError();
  }
}

/** Perché una password dei backup non va bene (null se va bene). */
export function backupPasswordProblem(pw: string): string | null {
  if (pw.trim() !== pw) return 'Niente spazi all’inizio o alla fine.';
  if (pw.length < 10) return 'Usa almeno 10 caratteri: per esempio tre parole a caso.';
  if (/^\d+$/.test(pw)) return 'Solo numeri si indovina facilmente: aggiungi lettere.';
  if (new Set(pw).size < 5) return 'Troppi caratteri ripetuti: scegline una più varia.';
  return null;
}
