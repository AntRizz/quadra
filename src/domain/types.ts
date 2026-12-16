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

/** Tipi di conto che possono contare nella liquidità (soldi spendibili subito). */
export const LIQUID_KINDS = new Set<string>(['conto', 'carta', 'prepagata', 'contanti', 'pagamenti', 'risparmio']);

/** Conta nel default: tutti tranne conti deposito e libretti, che sono risparmi messi da parte. */
export const liquidByDefault = (kind: string) => LIQUID_KINDS.has(kind) && kind !== 'risparmio';

/**
 * Il conto conta nella liquidità? La scelta scritta nel conto vince, altrimenti decide il tipo.
 * Investimenti, buoni e fondo pensione non contano mai.
 */
export const isLiquid = (a: { kind: string; liquid?: number | null }) =>
  LIQUID_KINDS.has(a.kind) && (a.liquid == null ? liquidByDefault(a.kind) : a.liquid === 1);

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
  /** 1 = conta nella liquidità, 0 = no (risparmio messo da parte), null = secondo il tipo. */
  liquid?: number | null;
  /** Conto a buoni: 'pasto' (si conta in buoni interi) o 'welfare' (credito in €, spese a voucher). */
  voucher?: VoucherMode | null;
  /** Valore attuale del buono pasto in centesimi. */
  unit_cents?: number | null;
  /** Buoni posseduti quando il conto è passato a buoni (JSON [{v, n}]). */
  voucher_base?: string | null;
}

export type VoucherMode = 'pasto' | 'welfare';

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
  vouchers?: string | null; // movimento a buoni: righe taglio × quantità (JSON [{v, n}])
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
