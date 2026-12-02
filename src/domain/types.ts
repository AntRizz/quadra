export type AccountKind = 'conto' | 'carta' | 'prepagata' | 'contanti' | 'risparmio' | 'investimenti' | 'pagamenti' | 'buoni' | 'previdenza';

export const ACCOUNT_KINDS: { value: AccountKind; label: string }[] = [
  { value: 'conto', label: 'Conto corrente' },
  { value: 'carta', label: 'Carta di credito' },
  { value: 'prepagata', label: 'Carta prepagata' },
  { value: 'pagamenti', label: 'Portafoglio pagamenti (PayPal, Satispay)' },
  { value: 'risparmio', label: 'Conto deposito o libretto' },
  { value: 'investimenti', label: 'Conto titoli o broker' },
  { value: 'contanti', label: 'Contanti' },
  // spendibili solo per certe cose: contano nel patrimonio ma non nella liquidità
  { value: 'buoni', label: 'Buoni pasto e welfare' },
  // vincolato fino alla pensione: conta nel patrimonio a parte, mai nella liquidità
  { value: 'previdenza', label: 'Fondo pensione' },
];

/** Conti che valgono quanto dice l'ultima valutazione (non il saldo dei movimenti). */
export const isValued = (kind: string) => kind === 'investimenti' || kind === 'previdenza';

export interface Account {
  id: number;
  name: string;
  kind: AccountKind;
  institution: string | null;
  currency: string;
  opening_balance_cents: number;
  opening_date: string | null;
  archived: number;
  import_profile: string | null;
  scope?: Scope;
  /** Colore del conto (es. "#7b3fe4"), per riconoscerlo a colpo d'occhio. */
  color?: string | null;
  /** A cosa serve il conto (es. "Domiciliazioni"). */
  note?: string | null;
}

/** Di casa (famiglia) o dell'impresa. */
export type Scope = 'casa' | 'impresa';

export interface Category {
  id: number;
  name: string;
  parent_id: number | null;
  kind: 'uscita' | 'entrata';
  tax_tag: string | null;
}

export type CategorySource = 'manuale' | 'regola' | 'storico' | 'dizionario';

export interface Transaction {
  id: number;
  account_id: number;
  date: string;
  amount_cents: number;
  description: string;
  category_id: number | null;
  category_source: CategorySource | null;
  transfer_peer_id: number | null;
  is_transfer: number;
  notes: string | null;
  import_hash: string | null;
  import_batch_id: number | null;
  plan_ref?: string | null;
  job_id?: number | null;
  review?: string | null; // motivo per cui è nella coda "Da rivedere"
  split_of?: number | null; // parte di uno scontrino diviso: id del movimento originale
}

export type MatchType = 'contiene' | 'inizia' | 'uguale';
export type Direction = 'tutti' | 'entrate' | 'uscite';

export interface Rule {
  id: number;
  priority: number;
  match_type: MatchType;
  pattern: string;
  direction: Direction;
  amount_min_cents: number | null;
  amount_max_cents: number | null;
  account_id: number | null;
  category_id: number | null;
  mark_transfer: number;
  enabled: number;
}
