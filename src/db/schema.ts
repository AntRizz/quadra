import { DEFAULT_CATEGORIES } from '../domain/categories';

// Ogni migrazione porta lo schema alla versione successiva. Non modificare quelle già pubblicate:
// aggiungerne di nuove in coda.
export const MIGRATIONS: string[] = [
  // v1
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);

  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'conto',
    institution TEXT,
    currency TEXT NOT NULL DEFAULT 'EUR',
    opening_balance_cents INTEGER NOT NULL DEFAULT 0,
    opening_date TEXT,
    archived INTEGER NOT NULL DEFAULT 0,
    import_profile TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE categories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    parent_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('uscita','entrata')),
    tax_tag TEXT,
    UNIQUE (parent_id, name)
  );

  CREATE TABLE import_batches (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    file_name TEXT,
    imported_at TEXT NOT NULL DEFAULT (datetime('now')),
    rows_total INTEGER NOT NULL,
    rows_new INTEGER NOT NULL,
    rows_duplicate INTEGER NOT NULL
  );

  CREATE TABLE transactions (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    category_source TEXT,
    transfer_peer_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
    is_transfer INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    import_hash TEXT,
    import_batch_id INTEGER REFERENCES import_batches(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX tx_account_date ON transactions(account_id, date);
  CREATE INDEX tx_date ON transactions(date);
  CREATE UNIQUE INDEX tx_import_hash ON transactions(account_id, import_hash) WHERE import_hash IS NOT NULL;

  CREATE TABLE rules (
    id INTEGER PRIMARY KEY,
    priority INTEGER NOT NULL DEFAULT 100,
    match_type TEXT NOT NULL CHECK (match_type IN ('contiene','inizia','uguale')),
    pattern TEXT NOT NULL,
    direction TEXT NOT NULL DEFAULT 'tutti' CHECK (direction IN ('tutti','entrate','uscite')),
    amount_min_cents INTEGER,
    amount_max_cents INTEGER,
    account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
    category_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
    mark_transfer INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // v2: mutui e prestiti, budget, salvadanai, scadenze
  `
  CREATE TABLE loans (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'prestito',
    lender TEXT,
    principal_cents INTEGER NOT NULL,
    annual_rate REAL NOT NULL DEFAULT 0,
    first_date TEXT NOT NULL,
    months INTEGER NOT NULL,
    method TEXT NOT NULL DEFAULT 'francese',
    account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    notes TEXT,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE budgets (
    category_id INTEGER PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
    amount_cents INTEGER NOT NULL
  );

  CREATE TABLE goals (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    target_cents INTEGER NOT NULL,
    target_date TEXT,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE goal_moves (
    id INTEGER PRIMARY KEY,
    goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    note TEXT
  );

  CREATE TABLE reminders (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    amount_cents INTEGER,
    due_date TEXT NOT NULL,
    recurrence TEXT NOT NULL DEFAULT 'nessuna',
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    notice_days INTEGER NOT NULL DEFAULT 3,
    notes TEXT,
    done INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // v3: collegamento tra un movimento e la scadenza o la rata che paga ("r:<id>:<data>" o "l:<id>:<n>")
  `
  ALTER TABLE transactions ADD COLUMN plan_ref TEXT;
  CREATE INDEX idx_tx_plan_ref ON transactions(plan_ref);
  `,
  // v4: soldi prestati a persone o ricevuti in prestito, con le restituzioni
  `
  CREATE TABLE person_loans (
    id INTEGER PRIMARY KEY,
    person TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('dato', 'ricevuto')),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    date TEXT NOT NULL,
    due_date TEXT,
    note TEXT,
    closed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE person_loan_moves (
    id INTEGER PRIMARY KEY,
    loan_id INTEGER NOT NULL REFERENCES person_loans(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    note TEXT
  );
  `,
  // v5: valore di mercato dei conti di investimento nel tempo (aggiornato a mano dall'app del broker)
  `
  CREATE TABLE valuations (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    value_cents INTEGER NOT NULL,
    UNIQUE (account_id, date)
  );
  `,
  // v6: foto degli scontrini (JPEG compresse) legate a un movimento
  `
  CREATE TABLE attachments (
    id INTEGER PRIMARY KEY,
    tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_attachments_tx ON attachments(tx_id);
  `,
  // v7: conti e categorie di casa o dell'impresa
  `
  ALTER TABLE accounts ADD COLUMN scope TEXT NOT NULL DEFAULT 'casa';
  ALTER TABLE categories ADD COLUMN scope TEXT NOT NULL DEFAULT 'casa';
  `,
  // v8: gestione del lavoro (persone, lavori = appezzamenti o commesse, diario delle ore e giornate)
  `
  CREATE TABLE workers (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('titolare','familiare','otd','oti','loagri','dipendente','collaboratore')),
    hourly_cost_cents INTEGER NOT NULL DEFAULT 0,
    hours_per_day REAL NOT NULL DEFAULT 6.5,
    active INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE jobs (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('appezzamento','commessa')),
    name TEXT NOT NULL,
    client TEXT,
    crop TEXT,
    hectares REAL,
    year INTEGER,
    budget_cents INTEGER,
    closed INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE work_log (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
    job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
    activity TEXT NOT NULL DEFAULT '',
    hours REAL NOT NULL CHECK (hours > 0),
    cost_cents INTEGER NOT NULL DEFAULT 0,
    notes TEXT
  );
  CREATE INDEX idx_work_date ON work_log(date);
  ALTER TABLE transactions ADD COLUMN job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL;
  `,
  // v9: fatture elettroniche emesse e ricevute, con il riepilogo IVA per aliquota
  `
  CREATE TABLE invoices (
    id INTEGER PRIMARY KEY,
    direction TEXT NOT NULL CHECK (direction IN ('emessa','ricevuta')),
    doc_type TEXT NOT NULL DEFAULT 'TD01',
    number TEXT NOT NULL,
    date TEXT NOT NULL,
    counterpart TEXT NOT NULL,
    counterpart_vat TEXT,
    description TEXT,
    taxable_cents INTEGER NOT NULL,
    vat_cents INTEGER NOT NULL,
    total_cents INTEGER NOT NULL,
    withholding_cents INTEGER NOT NULL DEFAULT 0,
    due_date TEXT,
    comp_rate REAL,
    vat_deductible INTEGER NOT NULL DEFAULT 1,
    paid_tx_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
    paid_date TEXT,
    job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
    source TEXT NOT NULL DEFAULT 'xml',
    dedupe TEXT NOT NULL UNIQUE,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_invoices_date ON invoices(date);
  CREATE TABLE invoice_vat (
    invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    rate REAL NOT NULL,
    nature TEXT,
    taxable_cents INTEGER NOT NULL,
    vat_cents INTEGER NOT NULL,
    esigibilita TEXT
  );
  CREATE INDEX idx_invoice_vat ON invoice_vat(invoice_id);
  `,
  // v10: finanza dell'impresa: rate non mensili e ambito dei finanziamenti, fidi, beni strumentali
  `
  ALTER TABLE loans ADD COLUMN freq INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE loans ADD COLUMN scope TEXT;
  CREATE TABLE credit_lines (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'scoperto',
    bank TEXT,
    account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    limit_cents INTEGER NOT NULL,
    used_cents INTEGER,
    rate REAL NOT NULL DEFAULT 0,
    fee_rate REAL NOT NULL DEFAULT 0,
    expiry TEXT,
    notes TEXT,
    archived INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE assets (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    purchase_date TEXT NOT NULL,
    cost_cents INTEGER NOT NULL,
    rate REAL NOT NULL,
    loan_id INTEGER REFERENCES loans(id) ON DELETE SET NULL,
    sold_date TEXT,
    sale_cents INTEGER,
    notes TEXT
  );
  `,
  // v11: fisco completo: corrispettivi giornalieri e immobili per l'IMU
  `
  CREATE TABLE receipts (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    gross_cents INTEGER NOT NULL,
    vat_rate REAL NOT NULL DEFAULT 10,
    notes TEXT
  );
  CREATE INDEX receipts_date ON receipts(date);
  CREATE TABLE properties (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    cat_class TEXT,
    value_cents INTEGER NOT NULL DEFAULT 0,
    rate_permille REAL NOT NULL,
    share_pct REAL NOT NULL DEFAULT 100,
    months INTEGER NOT NULL DEFAULT 12,
    exempt INTEGER NOT NULL DEFAULT 0,
    scope TEXT NOT NULL DEFAULT 'casa',
    notes TEXT
  );
  `,
  // v12: quaderno di campagna: appezzamenti e operazioni colturali (trattamenti, concimazioni, lavori, raccolte)
  `
  CREATE TABLE fields (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    crop TEXT NOT NULL,
    variety TEXT,
    area_ha REAL NOT NULL DEFAULT 0,
    cadastre TEXT,
    notes TEXT,
    archived INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE field_ops (
    id INTEGER PRIMARY KEY,
    field_id INTEGER NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    time TEXT,
    kind TEXT NOT NULL,
    product TEXT,
    reg_number TEXT,
    target TEXT,
    dose REAL,
    dose_unit TEXT,
    quantity REAL,
    unit TEXT,
    area_ha REAL,
    wait_days INTEGER,
    operator TEXT,
    cost_cents INTEGER,
    notes TEXT
  );
  CREATE INDEX idx_field_ops ON field_ops(field_id, date);
  `,
  // v13: ambito su salvadanai e scadenze, coda "Da rivedere" dopo l'import
  `
  ALTER TABLE goals ADD COLUMN scope TEXT NOT NULL DEFAULT 'casa';
  ALTER TABLE reminders ADD COLUMN scope TEXT;
  ALTER TABLE transactions ADD COLUMN review TEXT;
  CREATE INDEX idx_tx_review ON transactions(review) WHERE review IS NOT NULL;
  `,
  // v14: annullare un import rimette anche il saldo iniziale corretto dal file; cancellare il movimento
  // che pagava una fattura la rimette tra quelle aperte
  `
  ALTER TABLE import_batches ADD COLUMN balance_adjust_cents INTEGER NOT NULL DEFAULT 0;
  CREATE TRIGGER tx_delete_reopens_invoice BEFORE DELETE ON transactions
  BEGIN
    UPDATE invoices SET paid_tx_id = NULL, paid_date = NULL WHERE paid_tx_id = OLD.id;
  END;
  `,
  // v15: etichette (viaggio, lavori casa…), filtri salvati, garanzia sugli acquisti
  `
  CREATE TABLE tags (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    archived INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE tx_tags (
    tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (tx_id, tag_id)
  );
  CREATE INDEX idx_tx_tags_tag ON tx_tags(tag_id);
  CREATE TABLE saved_filters (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    filter TEXT NOT NULL
  );
  ALTER TABLE transactions ADD COLUMN warranty_until TEXT;
  CREATE INDEX idx_tx_warranty ON transactions(warranty_until) WHERE warranty_until IS NOT NULL;
  `,
  // v16: titoli e operazioni (PMA, plusvalenze, dividendi), budget mese per mese con riporto,
  // scontrino diviso su più categorie (le parti puntano al movimento originale con split_of)
  `
  CREATE TABLE securities (
    symbol TEXT PRIMARY KEY COLLATE NOCASE,
    name TEXT,
    asset_class TEXT NOT NULL DEFAULT 'azioni',
    price REAL,
    price_date TEXT
  );
  CREATE TABLE holding_ops (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('acquisto','vendita','dividendo')),
    symbol TEXT NOT NULL COLLATE NOCASE,
    quantity REAL NOT NULL DEFAULT 0,
    price REAL NOT NULL DEFAULT 0,
    fees_cents INTEGER NOT NULL DEFAULT 0,
    amount_cents INTEGER,
    notes TEXT
  );
  CREATE INDEX idx_holding_ops ON holding_ops(account_id, symbol, date);
  ALTER TABLE budgets ADD COLUMN rollover INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE budgets ADD COLUMN since TEXT;
  UPDATE budgets SET since = strftime('%Y-%m', 'now');
  CREATE TABLE budget_months (
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    PRIMARY KEY (category_id, month)
  );
  ALTER TABLE transactions ADD COLUMN split_of INTEGER REFERENCES transactions(id) ON DELETE CASCADE;
  CREATE INDEX idx_tx_split ON transactions(split_of) WHERE split_of IS NOT NULL;
  CREATE TRIGGER tx_split_part_back BEFORE DELETE ON transactions WHEN OLD.split_of IS NOT NULL
  BEGIN
    UPDATE transactions SET amount_cents = amount_cents + OLD.amount_cents WHERE id = OLD.split_of;
  END;
  `,
  // v17: saldo letto da ogni file importato, per riallineare il conto al saldo più recente
  // anche quando i file si importano in ordine sparso (prima il più nuovo, poi i vecchi)
  `
  ALTER TABLE import_batches ADD COLUMN balance_date TEXT;
  ALTER TABLE import_batches ADD COLUMN balance_file_cents INTEGER;
  `,
  // v18: colore e a cosa serve ogni conto (es. "Domiciliazioni", "Spese")
  `
  ALTER TABLE accounts ADD COLUMN color TEXT;
  ALTER TABLE accounts ADD COLUMN note TEXT;
  `,
  // v19: il conto conta nella liquidità? NULL = secondo il tipo (conti deposito e libretti esclusi)
  `
  ALTER TABLE accounts ADD COLUMN liquid INTEGER;
  `,
  // v20: movimento importato spostato su un altro conto: reimportando il file del conto d'origine
  // non deve ricomparire lì (l'impronta della banca è unica solo dentro lo stesso conto)
  `
  CREATE TABLE moved_imports (
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    import_hash TEXT NOT NULL,
    tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    PRIMARY KEY (account_id, import_hash)
  );
  CREATE INDEX idx_moved_tx ON moved_imports(tx_id);
  -- ricerca dei possibili doppioni (stesso conto e importo, data vicina): import e anteprima veloci anche con file lunghi
  CREATE INDEX idx_tx_dup ON transactions(account_id, amount_cents, date);
  `,
  // v21: abbonamenti, affitti e noleggi inseriti a mano (scadenze con kind = 'abbonamento'), collegati poi agli addebiti
  // riconosciuti dall'import (sub_key = esercente) e interrompibili (end_date = ultimo pagamento)
  `
  ALTER TABLE reminders ADD COLUMN kind TEXT;
  ALTER TABLE reminders ADD COLUMN sub_key TEXT;
  ALTER TABLE reminders ADD COLUMN end_date TEXT;
  ALTER TABLE reminders ADD COLUMN details TEXT;
  UPDATE reminders SET kind = 'abbonamento' WHERE notes = 'Abbonamento riconosciuto dai movimenti';
  `,
  // v22: conto di una sola voce pianificata (una rata, una scadenza, l'acconto IMU) diverso da quello della serie;
  // account_id NULL = per questa voce nessun conto. Cancellando il conto la voce torna al conto della serie.
  `
  CREATE TABLE plan_accounts (
    item_key TEXT PRIMARY KEY,
    account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE
  );
  `,
  // v23: conti a buoni (buoni pasto e welfare). voucher = 'pasto' | 'welfare'; unit_cents = valore attuale del
  // buono pasto; voucher_base = buoni posseduti quando il conto è passato a buoni (JSON [{v, n}]).
  // Sui movimenti vouchers = righe taglio × quantità (JSON [{v, n}], n con il segno dell'importo).
  `
  ALTER TABLE accounts ADD COLUMN voucher TEXT;
  ALTER TABLE accounts ADD COLUMN unit_cents INTEGER;
  ALTER TABLE accounts ADD COLUMN voucher_base TEXT;
  ALTER TABLE transactions ADD COLUMN vouchers TEXT;
  `,
  // v24: doppioni uniti dall'import (autoMerge.ts): com'erano prima i movimenti, per poter annullare ogni unione
  // (o tutte, annullando l'import) senza perdere categoria, note e importo scritti a mano. data = JSON.
  `
  CREATE TABLE merge_log (
    id INTEGER PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
    data TEXT NOT NULL
  );
  CREATE INDEX idx_merge_batch ON merge_log(batch_id);
  `,
  // v25: voci scritte a mano tolte da un import perché la banca non le ha (bankImport.ts), da poter rimettere.
  // data = JSON { row, tags }; restored_tx = il movimento rimesso, che gli import successivi non tolgono più.
  `
  CREATE TABLE set_aside (
    id INTEGER PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    restored_tx INTEGER REFERENCES transactions(id) ON DELETE SET NULL
  );
  CREATE INDEX idx_aside_batch ON set_aside(batch_id);
  CREATE INDEX idx_aside_tx ON set_aside(restored_tx);
  `,
];

/** SQL per caricare le categorie di partenza (solo al primo avvio). */
export function seedCategoriesSql(): { sql: string; params: (string | number | null)[] }[] {
  const out: { sql: string; params: (string | number | null)[] }[] = [];
  let id = 1;
  for (const group of DEFAULT_CATEGORIES) {
    const parentId = id++;
    out.push({
      sql: 'INSERT INTO categories (id, name, parent_id, kind, tax_tag) VALUES (?, ?, NULL, ?, NULL)',
      params: [parentId, group.name, group.kind],
    });
    for (const child of group.children) {
      out.push({
        sql: 'INSERT INTO categories (id, name, parent_id, kind, tax_tag) VALUES (?, ?, ?, ?, ?)',
        params: [id++, child.name, parentId, group.kind, child.taxTag ?? null],
      });
    }
  }
  return out;
}
