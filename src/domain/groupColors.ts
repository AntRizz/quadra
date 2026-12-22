// Un colore per ogni gruppo di categorie, lo stesso ovunque: lista dei movimenti, riquadri, torta, flussi e report PDF.
// Nell'app si usa la variabile CSS (cambia da sola nel tema scuro); nel PDF, sempre chiaro, il valore esadecimale.

export interface GroupColor {
  /** variabile di styles.css */
  css: string;
  /** stesso colore nel tema chiaro */
  hex: string;
}

const c = (name: string, hex: string): GroupColor => ({ css: `var(--${name})`, hex });

export const NO_GROUP: GroupColor = c('s-other', '#a8a29b');

const BY_GROUP: Record<string, GroupColor> = {
  Casa: c('s1', '#296c97'),
  Alimentari: c('s2', '#bb5c40'),
  'Auto e trasporti': c('s3', '#2f9a9e'),
  'Spese con buoni': c('s4', '#d29b41'),
  'Famiglia e figli': c('s5', '#924e87'),
  'Risparmio e investimenti': c('s6', '#8aa33a'),
  'Debiti e finanziamenti': c('s7', '#782c39'),
  'Cura della persona': c('s8', '#9f85aa'),
  'Tempo libero': c('g-free', '#c0527a'),
  Salute: c('g-health', '#c23b3b'),
  'Tasse e tributi': c('g-tax', '#6b6459'),
  Viaggi: c('g-travel', '#3f7fc4'),
  Tecnologia: c('g-tech', '#55639a'),
  Assicurazioni: c('g-ins', '#3d7a6b'),
  'Entrate da lavoro': c('pos', '#4d6a25'),
  'Altre entrate': c('s3', '#2f9a9e'),
  Varie: c('g-misc', '#8b6f5c'),
};

const FALLBACK: GroupColor[] = ['Viaggi', 'Alimentari', 'Tecnologia', 'Risparmio e investimenti', 'Famiglia e figli', 'Assicurazioni', 'Spese con buoni', 'Tempo libero'].map((g) => BY_GROUP[g]);

/** Colore del gruppo. Un gruppo creato o rinominato dall'utente ne riceve uno fisso, scelto dal nome. */
export function groupColor(group: string | null | undefined): GroupColor {
  if (!group) return NO_GROUP;
  const known = Object.hasOwn(BY_GROUP, group) ? BY_GROUP[group] : undefined;
  if (known) return known;
  let h = 0;
  for (const ch of group) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return FALLBACK[h % FALLBACK.length];
}

/** Categoria di una voce pianificata riconosciuta dal titolo (es. "Mutuo casa: rata 38/300"), per l'icona. */
const BY_TITLE: [RegExp, string, string][] = [
  [/\b(mutuo)\b/i, 'Casa', 'Mutuo'],
  [/\b(condomin\w*)\b/i, 'Casa', 'Condominio'],
  [/\b(tari|rifiuti)\b/i, 'Tasse e tributi', 'TARI'],
  [/\b(imu)\b/i, 'Tasse e tributi', 'IMU'],
  [/\b(bollo)\b/i, 'Tasse e tributi', 'Bollo auto'],
  [/\b(canone rai)\b/i, 'Tasse e tributi', 'Canone RAI'],
  [/\b(f24|irpef|730|tasse|imposte)\b/i, 'Tasse e tributi', 'IRPEF e addizionali'],
  [/\b(assicurazione|polizza|rc auto|rca)\b/i, 'Assicurazioni', 'Altre polizze'],
  [/\b(revisione|tagliando)\b/i, 'Auto e trasporti', 'Revisione e tagliandi'],
  [/\b(affitto)\b/i, 'Casa', 'Affitto'],
  [/\b(luce)\b/i, 'Casa', 'Luce'],
  [/\b(gas)\b/i, 'Casa', 'Gas'],
  [/\b(acqua)\b/i, 'Casa', 'Acqua'],
  [/\b(internet|telefono|fibra)\b/i, 'Casa', 'Internet e telefono'],
  [/\b(prestito|finanziamento|cessione)\b/i, 'Debiti e finanziamenti', 'Prestito personale'],
];

export function plannedCategory(title: string): { group: string; name: string } | null {
  const hit = BY_TITLE.find(([re]) => re.test(title));
  return hit ? { group: hit[1], name: hit[2] } : null;
}
