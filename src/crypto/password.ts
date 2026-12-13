// Password del profilo (dalla 1.11 al posto del PIN). Resta solo sul telefono: deriva la chiave che cifra l'archivio.
// Chi aveva già un PIN continua a entrare con quello: un PIN è una password corta, il formato dell'archivio non cambia.

/** Perché una password nuova non va bene (null se va bene). */
export function passwordProblem(pw: string): string | null {
  if (pw.trim() !== pw) return 'Niente spazi all’inizio o alla fine.';
  if (pw.length < 8) return 'Usa almeno 8 caratteri (meglio se te la suggerisce il telefono).';
  if (/^\d+$/.test(pw)) return 'Solo numeri si indovina facilmente: aggiungi lettere.';
  if (new Set(pw).size < 4) return 'Troppi caratteri ripetuti: scegline una più varia.';
  return null;
}

// niente caratteri che si confondono (0/O, 1/l/I) né simboli difficili da scrivere sulla tastiera del telefono
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';

function pick(set: string, rnd: Uint32Array, i: number): string {
  return set[rnd[i] % set.length];
}

/**
 * Password efficace suggerita da Quadra: 4 gruppi da 4 caratteri separati da trattini (es. "Kp7m-Qx3d-…"),
 * circa 90 bit casuali. Ogni gruppo ha almeno una maiuscola, una minuscola e una cifra.
 */
export function suggestPassword(): string {
  const groups: string[] = [];
  const rnd = new Uint32Array(32);
  crypto.getRandomValues(rnd);
  let k = 0;
  for (let g = 0; g < 4; g++) {
    const chars = [pick(UPPER, rnd, k++), pick(LOWER, rnd, k++), pick(DIGITS, rnd, k++), pick(LOWER + UPPER + DIGITS, rnd, k++)];
    // mescola il gruppo
    for (let i = chars.length - 1; i > 0; i--) {
      const j = rnd[k++] % (i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    groups.push(chars.join(''));
  }
  return groups.join('-');
}

/** Nome utente "pulito" (minuscole, senza spazi ai lati): due profili non possono avere lo stesso. */
export function normalizeUser(u: string): string {
  return u.trim().toLowerCase();
}

/** Nome utente proposto dal nome del profilo: "Anna Rossi" → "anna.rossi". */
export function userFromName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return base || 'quadra';
}
