import { Ic } from './icons';
import { ChevronLeft } from 'lucide-react';
import { FileUp } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePlus } from './plusAction';
import { AccountSelect, Empty, Field, Money, inputToCents, Picker, Segmented, useApp, useQuery, Help } from './common';
import * as repo from '../domain/repo';
import { matchPlans, type MatchResult } from '../domain/planRepo';
import { guessAccount, looksPartial, runBankImport, type ReplaceResult } from '../domain/bankImport';
import { MergeDoubts, MergedList, SetAsideList } from './MergedDuplicates';
import { matchPeople } from '../domain/peopleRepo';
import { linkManualSubscriptions } from '../domain/subscriptions';
import { type ParsedRow, applyMapping, detectMapping, fileBalance, fixZeroAmountColumn, refineMapping, headerLabels, headerSignature, zeroAmountCheck, type ColumnMapping, type Grid } from '../import/mapping';
import { readBankFile } from '../import/readers';
import type { StructuredResult } from '../import/structured';
import { formatDate, formatMonth, todayIso } from '../domain/dates';
import type { Tab } from './App';
import { SafeDuplicatesButton } from './Transactions';
import { pickerAccept } from '../platform/ios';
import { maybeAskReview } from '../platform/review';
import { MatchDoubts } from './MatchDoubts';
import { importVoucherRows, suggestVoucherAccount, type VoucherImportSummary } from '../domain/voucherImport';
import { VoucherImportBox, VoucherImportLines } from './VoucherImport';

interface FileRead {
  name: string;
  grid: Grid | null;
  structured: StructuredResult | null;
  /** conto riconosciuto dal file */
  guess: number | null;
}
type Summary = repo.ImportSummary & {
  accountId: number;
  accountName: string;
  fileName: string;
  matched: MatchResult;
  people: number;
  vouchers: VoucherImportSummary | null;
  replaced: ReplaceResult | null;
  /** saldo scritto dall'utente, non letto dal file */
  typed: boolean;
};
type Account = repo.AccountWithBalance;

/** Colonne da usare per questo file: quelle salvate sul conto se il file è dello stesso tipo, altrimenti riconosciute da sole. */
function mappingFor(g: Grid, account: Account | undefined): { mapping: ColumnMapping; known: boolean } {
  const saved = account?.import_profile ? (JSON.parse(account.import_profile) as ColumnMapping) : null;
  const savedOk = saved && g[saved.headerRow] && Math.max(saved.date, ...(saved.description ?? [0])) < g[saved.headerRow].length;
  const detected = detectMapping(g);
  // La mappatura salvata vale solo per lo stesso tipo di file; se manca l'impronta, prevale il riconoscimento automatico.
  const sameFile = saved?.headerSig ? headerSignature(g, saved.headerRow) === saved.headerSig : !detected;
  const m = savedOk && sameFile ? saved : detected;
  // la mappatura salvata ha già le scelte dell'utente (es. segni invertiti): solo il controllo degli zeri
  return m ? { mapping: m === saved ? fixZeroAmountColumn(g, m) : refineMapping(g, m), known: true } : { mapping: blankMapping(g), known: false };
}

export function ImportPage({ go, incoming = null }: { go: (t: Tab) => void; incoming?: File | null }) {
  const { db, toast } = useApp();
  const accounts = useQuery((d) => repo.listAccounts(d));
  const batches = useQuery((d) => repo.listImportBatches(d));
  // con un solo conto non c'è niente da scegliere
  const single = accounts.length === 1 ? accounts[0].id : null;
  const [accountId, setAccountId] = useState<number | null>(single);
  const [file, setFile] = useState<FileRead | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [known, setKnown] = useState(true); // colonne riconosciute da sole: l'editor resta chiuso
  const [queue, setQueue] = useState<File[]>([]);
  const [progress, setProgress] = useState({ n: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [replaceChoice, setReplaceChoice] = useState<boolean | null>(null); // null = scelta dell'app
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  usePlus('File', 'Scegli i file della banca', () => (picker.current ? picker.current.click() : go('conti')));

  const grid = file?.grid ?? null;
  const structured = file?.structured ?? null;
  const account = accounts.find((a) => a.id === accountId);
  // saldo già fissato nel conto (scritto nella configurazione, da un file o dalla banca)
  const fixedDate = useQuery((d) => (accountId ? repo.anchorDate(d, accountId) : null), [accountId]);

  function setColumns(g: Grid, acc: number | null) {
    const m = mappingFor(g, repo.listAccounts(db).find((a) => a.id === acc));
    setMapping(m.mapping);
    setKnown(m.known);
    setError(m.known ? null : 'Non ho riconosciuto le colonne da solo: indicale qui sotto.');
  }

  /** Legge un file e ne riconosce il conto. chosen = conto già scelto a mano. */
  async function readFile(f: File, chosen: number | null) {
    setError(null);
    setFile(null);
    setMapping(null);
    setTyped('');
    setReplaceChoice(null);
    setAccountId(chosen ?? single);
    try {
      const read = await readBankFile(f);
      const g = read.kind === 'structured' ? null : read.grid;
      const res = read.kind === 'structured' ? read.res : null;
      const rows = res ? res.rows : g ? applyMapping(g, mappingFor(g, undefined).mapping).rows : [];
      const guess = guessAccount(db, { name: f.name, grid: g, rows });
      const acc = chosen ?? single ?? guess;
      setAccountId(acc);
      setFile({ name: f.name, grid: g, structured: res, guess });
      if (g) setColumns(g, acc);
      if (res && !res.rows.length) setError(`File ${res.format} letto, ma senza movimenti contabilizzati.`);
    } catch (e) {
      setError(`${f.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  function onFiles(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    setSummaries([]);
    setQueue(files.slice(1));
    setProgress({ n: 1, total: files.length });
    // più file insieme sono di conti diversi: ognuno va riconosciuto
    void readFile(files[0], files.length === 1 && !file ? accountId : null);
  }

  /** Passa al prossimo file scelto, o chiude il giro. */
  function next() {
    const [f, ...rest] = queue;
    setQueue(rest);
    if (f) {
      setProgress((p) => ({ ...p, n: p.n + 1 }));
      void readFile(f, null);
    } else {
      setFile(null);
      setMapping(null);
      setError(null);
      setAccountId(single);
    }
    window.scrollTo(0, 0);
  }

  function chooseAccount(id: number | null) {
    setAccountId(id);
    setTyped('');
    setReplaceChoice(null);
    if (grid) setColumns(grid, id);
  }

  // file arrivato da "Condividi → Quadra"
  useEffect(() => {
    if (!incoming) return;
    setProgress({ n: 1, total: 1 });
    void readFile(incoming, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parsed = useMemo(() => (grid && mapping ? applyMapping(grid, mapping) : null), [grid, mapping]);
  const zero = useMemo(() => (grid && mapping && parsed ? zeroAmountCheck(grid, mapping, parsed.rows) : null), [grid, mapping, parsed]);
  const rows = parsed?.rows ?? structured?.rows ?? NO_ROWS;
  const fileBal = useMemo(() => (grid && mapping && parsed ? fileBalance(grid, mapping, parsed.rows) : structured?.endBalance ?? null), [grid, mapping, parsed, structured]);
  // il file non dice il saldo: vale quello scritto qui, di oggi
  const typedCents = fileBal || !typed.trim() ? null : inputToCents(typed);
  const typedBad = !fileBal && !!typed.trim() && typedCents == null;
  const endBalance = useMemo(() => fileBal ?? (typedCents != null ? { date: todayIso(), balance_cents: typedCents } : null), [fileBal, typedCents]);
  const partial = useMemo(() => looksPartial(rows), [rows]);
  const replace = replaceChoice ?? !partial;

  // buoni pasto nel file: il conto a buoni da cui scalarli (scelto, ricordato o proposto)
  const mealAccounts = accounts.filter((a) => a.voucher === 'pasto' && a.id !== accountId);
  const suggestedVoucherAcc = useQuery((d) => (accountId ? suggestVoucherAccount(d, accountId) : null), [accountId]);
  const chosenVoucherAcc = mapping?.voucherAccount;
  const voucherAcc = !parsed?.vouchers.length || chosenVoucherAcc === null
    ? null
    : mealAccounts.find((a) => a.id === chosenVoucherAcc)?.id ?? suggestedVoucherAcc;
  // le righe pagate solo con i buoni non sono "non importate" se i buoni si scalano
  const voucherRowsRead = new Set(voucherAcc ? parsed?.vouchers.map((r) => r.sourceRow) : []);
  const skipped = (parsed ?? structured)?.skipped.filter((k) => !voucherRowsRead.has(k.row)) ?? [];

  function doImport() {
    if (!accountId || !file || typedBad) return;
    // euro, buoni e voci sostituite entrano insieme: "Annulla" rimette tutto com'era
    const { r, vouchers } = db.transaction(() => {
      const r = runBankImport(db, accountId, rows, file.name, endBalance, replace);
      return { r, vouchers: voucherAcc && parsed ? importVoucherRows(db, voucherAcc, parsed.vouchers, r.summary.batchId) : null };
    });
    const ids = [...db.all<{ id: number }>('SELECT id FROM transactions WHERE import_batch_id = ? AND account_id = ?', [r.summary.batchId, accountId]).map((t) => t.id), ...r.auto.kept];
    const s: Summary = {
      ...r.summary, accountId, accountName: account?.name ?? '', fileName: file.name, vouchers, replaced: r.replaced,
      matched: matchPlans(db, ids), people: matchPeople(db, ids), typed: !fileBal && !!endBalance,
    };
    if (grid && mapping) repo.saveImportProfile(db, accountId, { ...mapping, headerSig: headerSignature(grid, mapping.headerRow) });
    setSummaries((l) => [...l, s]);
    const subsLinked = linkManualSubscriptions(db);
    toast(`Importati ${s.inserted} movimenti.${subsLinked ? ` Riconosciuti ${subsLinked === 1 ? '1 abbonamento o contratto inserito' : `${subsLinked} abbonamenti o contratti inseriti`} a mano.` : ''}`);
    if (s.inserted > 0 && !queue.length) setTimeout(() => void maybeAskReview(), 2500);
    next();
  }

  const back = <div className="page-head"><button type="button" className="back-link" onClick={() => go('movimenti')}><ChevronLeft size={18} strokeWidth={1.8} aria-hidden="true" />Movimenti</button></div>;
  if (!accounts.length) {
    return (
      <section className="page">
        {back}
        <h1>Importa movimenti</h1>
        <div className="card">
          <p>Prima crea il conto in cui importare i movimenti.</p>
          <button className="btn primary" onClick={() => go('conti')}>Aggiungi un conto</button>
        </div>
      </section>
    );
  }

  const currency = account?.currency ?? 'EUR';
  const guessed = file?.guess != null && file.guess === accountId && accounts.length > 1;
  const mismatch = file?.guess != null && accountId != null && file.guess !== accountId ? accounts.find((a) => a.id === file.guess) : null;
  const columnsNeedCare = !known || (zero?.zeros ?? 0) > 0;

  return (
    <section className="page">
      {back}
      <h1>Importa movimenti</h1>
      <div className="card">
        <Field label="File della banca" hint={file ? undefined : 'Anche più file insieme, uno per conto. CSV, Excel (.xlsx), CAMT.053 (XML), MT940, OFX o QIF: dal sito o dall’app della banca, lista movimenti, esporta.'}>
          <span className="file-btn">
            <input ref={picker} type="file" multiple accept={pickerAccept('.csv,.txt,.xlsx,.xls,.xml,.ofx,.qfx,.qif,.camt,.053,.sta,.mt940,.940,text/csv,text/xml,application/xml')} onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
            <span className="file-btn-face" aria-hidden="true"><Ic i={FileUp} /> {file?.name ?? 'Scegli i file'}</span>
          </span>
        </Field>
        {progress.total > 1 && (file || error) && <p className="small muted">File {progress.n} di {progress.total}</p>}
        {accounts.length > 1 && (
          <Field label={guessed ? 'Conto (riconosciuto dal file)' : 'Conto'} group>
            <AccountSelect value={accountId} onChange={chooseAccount} placeholder="Scegli il conto" buttons />
          </Field>
        )}
        {file && !accountId && <p className="warn">Non capisco di quale conto è questo file: toccalo qui sopra. La prossima volta lo riconosco da solo.</p>}
        {mismatch && <p className="warn">Questo file sembra di {mismatch.name}, non di {account?.name}. <button type="button" className="link" onClick={() => chooseAccount(mismatch.id)}>Usa {mismatch.name}</button></p>}
        {!file && <div className="help-inline"><Help>Il file viene letto solo su questo telefono: non viene caricato da nessuna parte. Il conto lo riconosco dai movimenti già importati, dalle colonne o dal nome del file.</Help></div>}
        {error && <p className="error">{error}</p>}
        {queue.length > 0 && (file || error) && <button type="button" className="btn small" onClick={next}>Salta questo file</button>}
      </div>

      {file && (parsed || structured?.rows.length) && (
        <div className="card">
          {accountId && <ImportPreviewBox accountId={accountId} rows={rows} endBalance={endBalance} typed={!fileBal && !!endBalance} fixedDate={fixedDate} currency={currency} replace={replace} partial={partial} onReplace={setReplaceChoice} />}
          {accountId && !fileBal && rows.length > 0 && (
            <Field label="Quanto hai adesso su questo conto? (facoltativo)" hint={typedBad ? undefined : 'Il file non dice il saldo. Se lo scrivi, il conto segna esattamente quello; altrimenti lo calcolo dai movimenti.'}>
              <input inputMode="decimal" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Saldo che vedi in banca" />
            </Field>
          )}
          {typedBad && <p className="error">Saldo non valido (es. 1250,00).</p>}
          {parsed && parsed.vouchers.length > 0 && mapping && (
            <VoucherImportBox rows={parsed.vouchers} accounts={mealAccounts} accountId={voucherAcc} onChange={(id) => setMapping({ ...mapping, voucherAccount: id })} go={go} />
          )}
          {zero && zero.zeros > 0 && (
            <p className="warn">
              {zero.zeros} movimenti risultano con importo 0{zero.sample != null ? ` (nella colonna scelta c'è «${zero.sample}»)` : ''}. Controlla che la colonna Importo sia quella giusta prima di importare.
            </p>
          )}
          {rows.some((r) => r.currency && r.currency !== currency) && (
            <p className="warn">Alcune righe sono in una valuta diversa da quella del conto: verranno importate con l&rsquo;importo originale.</p>
          )}
          {mapping?.invertSign && rows.length > 0 && rows.every((r) => r.amount_cents <= 0) && (
            <div className="help-inline"><Help>Nel file gli importi sono tutti positivi ma sono pagamenti fatti: li leggo come uscite. Se non è così, togli «Inverti i segni» nelle colonne.</Help></div>
          )}
          <button className="btn primary wide" disabled={!accountId || typedBad || (!rows.length && !voucherAcc)} onClick={doImport}>
            {accountId ? `Conferma: importa in ${account?.name}` : 'Scegli il conto qui sopra'}
          </button>
          <details className="small import-details">
            <summary>Movimenti letti dal file ({rows.length}{skipped.length ? `, ${skipped.length} non importati` : ''})</summary>
            <ul className="list preview">
              {rows.slice(0, 8).map((r) => (
                <li key={r.sourceRow} className="row">
                  <div>
                    <div className="row-title">{r.description || '(senza descrizione)'}</div>
                    <div className="row-sub">{formatDate(r.date)}{r.currency && r.currency !== currency ? ` · ${r.currency}` : ''}</div>
                  </div>
                  <Money cents={r.amount_cents} signed />
                </li>
              ))}
            </ul>
            {rows.length > 8 && <p className="muted">e altri {rows.length - 8}.</p>}
            {skipped.length > 0 && (
              <>
                <p><b>Righe non importate.</b> Le operazioni annullate, rifiutate o in sospeso non hanno mosso denaro; le altre non hanno una data o un importo leggibili.</p>
                <ul className="plain">
                  {skipped.slice(0, 20).map((k) => (
                    <li key={k.row}>Riga {k.row}: {k.reason}{grid?.[k.row - 1] && mapping ? ` · ${headerLabels(grid, k.row - 1).filter((_, i) => mapping.description.includes(i) || i === mapping.amount).join(' · ')}` : ''}</li>
                  ))}
                </ul>
              </>
            )}
          </details>
          {grid && mapping && (
            <details key={`${file.name}-${known}`} className="small import-details" open={columnsNeedCare || undefined}>
              <summary>{known ? 'Colonne riconosciute da sole: controlla o cambia' : 'Indica le colonne del file'}</summary>
              <MappingEditor grid={grid} mapping={mapping} onChange={setMapping} />
            </details>
          )}
        </div>
      )}

      {!file && summaries.map((s) => <SummaryCard key={s.batchId} summary={s} />)}
      {!file && summaries.length > 0 && (
        <>
          <MergeDoubts />
          <MatchDoubts />
          <div className="actions left"><button className="btn primary" onClick={() => go('movimenti')}>Vai ai movimenti</button></div>
        </>
      )}

      <div className="card">
        <h2>Import recenti</h2>
        <RecentImports batches={batches} />
      </div>
    </section>
  );
}
const NO_ROWS: ParsedRow[] = [];

/** Com'è andato l'import di un file, con quello che si può ancora annullare. */
function SummaryCard({ summary }: { summary: Summary }) {
  const { db, toast } = useApp();
  const undone = useQuery((d) => !d.get('SELECT 1 AS x FROM import_batches WHERE id = ?', [summary.batchId]), [summary.batchId]);
  const now = useQuery((d) => repo.listAccounts(d, true).find((a) => a.id === summary.accountId));
  if (undone) return <div className="card soft"><h2>{summary.accountName}</h2><p className="small">Import annullato: è tutto com&rsquo;era prima.</p></div>;
  const rep = summary.replaced;
  return (
    <>
      <div className="card soft">
        <h2>Fatto: {summary.accountName}</h2>
        {now && <p>Saldo del conto: <b><Money cents={now.balance_cents} currency={now.currency} /></b></p>}
        <ul className="plain">
          <li>{summary.inserted} movimenti nuovi</li>
          {summary.duplicates > 0 && <li>{summary.duplicates} già importati prima, saltati{summary.moved ? ` (${summary.moved} spostati su un altro conto)` : ''}</li>}
          {summary.categorized > 0 && <li>{summary.categorized} categorizzati automaticamente</li>}
          {summary.transfers > 0 && <li>{summary.transfers} giroconti riconosciuti</li>}
          {!!rep?.pending.length && <li>{rep.pending.length === 1 ? '1 voce scritta a mano è' : `${rep.pending.length} voci scritte a mano sono`} degli ultimi giorni e la banca non {rep.pending.length === 1 ? 'l’ha' : 'le ha'} ancora: {rep.pending.length === 1 ? 'resta' : 'restano'} fino al prossimo import</li>}
          {summary.vouchers && <VoucherImportLines s={summary.vouchers} done />}
          {summary.matched.reminders + summary.matched.installments > 0 && (
            <li>
              {summary.matched.installments ? `${summary.matched.installments} rate di mutui o prestiti` : ''}
              {summary.matched.installments && summary.matched.reminders ? ' e ' : ''}
              {summary.matched.reminders ? `${summary.matched.reminders} scadenze` : ''} riconosciute come pagate
            </li>
          )}
          {!!summary.matched.doubts && <li>{summary.matched.doubts === 1 ? '1 movimento' : `${summary.matched.doubts} movimenti`} da confermare: sono indeciso, guarda qui sotto</li>}
          {!!summary.people && <li>{summary.people} restituzioni di prestiti tra persone riconosciute</li>}
          {summary.older && (
            <li>
              {summary.older.count === 1 ? '1 movimento è' : `${summary.older.count} movimenti sono`} del {formatDate(summary.older.date)} o precedenti, già compresi nel saldo fissato a quella data: {summary.older.count === 1 ? 'è entrato' : 'sono entrati'} nello storico e nei grafici, il saldo di oggi non è cambiato.
            </li>
          )}
          {summary.balance && summary.balance.after_cents !== summary.balance.file_cents && (
            <li>
              Il file dice <Money cents={summary.balance.file_cents} /> al {formatDate(summary.balance.date)}, ma il conto resta allineato al saldo più recente (al {formatDate(summary.balance.aligned_to)}): a quella data risulta <Money cents={summary.balance.after_cents} />. Di solito vuol dire che mancano dei movimenti tra i due file.
            </li>
          )}
        </ul>
        <div className="actions left">
          <SafeDuplicatesButton batchId={summary.batchId} />
          <button className="btn" onClick={() => { repo.undoImport(db, summary.batchId); toast('Import annullato: tutto com’era prima.'); }}>Annulla l&rsquo;import</button>
        </div>
      </div>
      <SetAsideList batchId={summary.batchId} />
      <MergedList batchId={summary.batchId} />
    </>
  );
}

/**
 * Import recenti: i file importati raggruppati per mese (gli ultimi 3 mesi, poi "Mostra tutti"). I saldi scritti a mano non
 * portano movimenti: restano nascosti in fondo, da aprire solo se serve annullarne uno.
 */
function RecentImports({ batches }: { batches: ReturnType<typeof repo.listImportBatches> }) {
  const { db } = useApp();
  const [all, setAll] = useState(false);
  const [manual, setManual] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const merges = useQuery((d) => new Map(d.all<{ b: number; n: number }>('SELECT b, COUNT(*) AS n FROM (SELECT batch_id AS b FROM merge_log UNION ALL SELECT batch_id FROM set_aside WHERE restored_tx IS NULL) GROUP BY b').map((r) => [r.b, r.n])));
  const isManual = (b: (typeof batches)[number]) => b.file_name === 'Saldo inserito a mano' && !b.rows_new;
  const files = batches.filter((b) => !isManual(b));
  const hand = batches.filter(isManual);
  // raggruppati per mese, i più recenti in alto
  const months: { month: string; items: typeof files }[] = [];
  for (const b of files) {
    const m = b.imported_at.slice(0, 7);
    const g = months.find((x) => x.month === m);
    if (g) g.items.push(b);
    else months.push({ month: m, items: [b] });
  }
  const when = (iso: string) => `${formatDate(iso.slice(0, 10))} ${iso.slice(11, 16)}`;
  const row = (b: (typeof batches)[number]) => (
    <li key={b.id} className="row">
      <div>
        <div className="row-title">{isManual(b) ? `Saldo scritto a mano · ${b.account_name}` : b.file_name}</div>
        <div className="row-sub">{isManual(b) ? when(b.imported_at) : `${b.account_name} · ${when(b.imported_at)} · ${b.rows_new} nuovi, ${b.rows_duplicate} doppioni`}</div>
        {!!merges.get(b.id) && <button className="link small" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? null : b.id)}>{open === b.id ? 'Nascondi' : `Vedi cosa ho unito o tolto (${merges.get(b.id)})`}</button>}
        {open === b.id && <><SetAsideList batchId={b.id} /><MergedList batchId={b.id} /></>}
      </div>
      <button className="btn small" onClick={() => { if (window.confirm(isManual(b) ? 'Annullare questo saldo scritto a mano?' : 'Annullare questo import? I movimenti aggiunti verranno cancellati, quelli scritti a mano tornano com’erano.')) repo.undoImport(db, b.id); }}>Annulla</button>
    </li>
  );
  if (!batches.length) return <Empty>Nessun import ancora.</Empty>;
  return (
    <>
      {files.length ? months.slice(0, all ? undefined : 3).map((g) => (
        <div key={g.month} className="day">
          <div className="day-head">{formatMonth(g.month)} · {g.items.length === 1 ? '1 file' : `${g.items.length} file`}</div>
          <ul className="list">{g.items.map(row)}</ul>
        </div>
      )) : <p className="muted small">Nessun file importato ancora.</p>}
      {months.length > 3 && <button className="link small" onClick={() => setAll(!all)}>{all ? 'Mostra solo gli ultimi mesi' : `Mostra tutti i mesi (${months.length})`}</button>}
      {hand.length > 0 && (
        <>
          <button className="link small" onClick={() => setManual(!manual)} aria-expanded={manual}>
            {manual ? 'Nascondi i saldi scritti a mano' : `Saldi scritti a mano (${hand.length})`}
          </button>
          {manual && <ul className="list">{hand.map(row)}</ul>}
        </>
      )}
    </>
  );
}

function blankMapping(grid: Grid): ColumnMapping {
  return { headerRow: 0, date: 0, description: grid[0]?.length > 1 ? [1] : [], amount: grid[0]?.length > 2 ? 2 : null, debit: null, credit: null, fee: null, currency: null, status: null, dateOrder: 'dmy', invertSign: false };
}

function MappingEditor({ grid, mapping, onChange }: { grid: Grid; mapping: ColumnMapping; onChange: (m: ColumnMapping) => void }) {
  const labels = headerLabels(grid, mapping.headerRow);
  const set = (p: Partial<ColumnMapping>) => onChange({ ...mapping, ...p });
  const sampleRow = grid[mapping.headerRow + 1] ?? [];
  const sample = (i: number) => {
    const c = sampleRow[i];
    return c == null || c === '' ? undefined : `es. ${c instanceof Date ? c.toISOString().slice(0, 10) : String(c)}`.slice(0, 60);
  };
  const col = (value: number | null, on: (v: number | null) => void, optional = true, title = 'Colonna') => (
    <Picker<number | null>
      value={value}
      onChange={on}
      title={title}
      options={[...(optional ? [{ value: null, label: 'Nessuna' }] : []), ...labels.map((l, i) => ({ value: i, label: l, sub: sample(i) }))]}
    />
  );
  const twoCols = mapping.amount == null;
  return (
    <div className="mapping">
      <Field label="Riga di intestazione" hint="La riga del file con i nomi delle colonne.">
        <Picker
          value={mapping.headerRow}
          onChange={(v) => set({ headerRow: v })}
          title="Riga di intestazione"
          options={grid.slice(0, 40).map((r, i) => ({ value: i, label: `Riga ${i + 1}`, sub: r.filter((c) => c != null && c !== '').slice(0, 4).join(' | ').slice(0, 80) }))}
        />
      </Field>
      <div className="grid2">
        <Field label="Data">{col(mapping.date, (v) => set({ date: v ?? 0 }), false)}</Field>
        <Field label="Ordine data" group>
          <Segmented<'dmy' | 'mdy'> label="Ordine data" value={mapping.dateOrder} onChange={(v) => set({ dateOrder: v })} options={[{ value: 'dmy', label: 'gg/mm/aaaa' }, { value: 'mdy', label: 'mm/gg/aaaa' }]} />
        </Field>
      </div>
      <div className="grid2">
        <Field label="Descrizione">{col(mapping.description[0] ?? null, (v) => set({ description: [v, mapping.description[1]].filter((x): x is number => x != null) }))}</Field>
        <Field label="Descrizione (aggiuntiva)">{col(mapping.description[1] ?? null, (v) => set({ description: [mapping.description[0], v].filter((x): x is number => x != null) }))}</Field>
      </div>
      <div className="seg small" role="group" aria-label="Formato importi">
        <button className={!twoCols ? 'on' : ''} onClick={() => set({ amount: mapping.debit ?? mapping.credit ?? 0, debit: null, credit: null })}>Una colonna importo</button>
        <button className={twoCols ? 'on' : ''} onClick={() => set({ amount: null, debit: mapping.amount ?? 0, credit: null })}>Colonne Dare e Avere</button>
      </div>
      {twoCols ? (
        <div className="grid2">
          <Field label="Uscite (Dare)">{col(mapping.debit, (v) => set({ debit: v }))}</Field>
          <Field label="Entrate (Avere)">{col(mapping.credit, (v) => set({ credit: v }))}</Field>
        </div>
      ) : (
        <Field label="Importo">{col(mapping.amount, (v) => set({ amount: v }), false)}</Field>
      )}
      <div className="grid2">
        <Field label="Commissione (da sottrarre)">{col(mapping.fee, (v) => set({ fee: v }))}</Field>
        <Field label="Stato operazione">{col(mapping.status, (v) => set({ status: v }))}</Field>
      </div>
      <label className="check">
        <input type="checkbox" checked={mapping.invertSign} onChange={(e) => set({ invertSign: e.target.checked })} />
        Inverti i segni (alcune carte di credito scrivono le spese come numeri positivi)
      </label>
    </div>
  );
}

/**
 * Riepilogo prima di confermare: l'import viene provato e annullato, quindi i numeri sono quelli veri
 * (righe nuove, già presenti, possibili doppioni, solo storico) con il saldo del conto prima e dopo.
 */
function ImportPreviewBox({ accountId, rows, endBalance, typed, fixedDate, currency, replace, partial, onReplace }: {
  accountId: number;
  rows: ParsedRow[];
  endBalance: { date: string; balance_cents: number } | null;
  /** il saldo l'ha scritto l'utente, non il file */
  typed: boolean;
  fixedDate: string | null;
  currency: string;
  replace: boolean;
  partial: boolean;
  onReplace: (v: boolean) => void;
}) {
  const data = useQuery((d) => {
    if (!rows.length) return null;
    try {
      const p = repo.previewImport(d, accountId, rows, endBalance, replace);
      // con la scelta spenta serve comunque sapere se ci sarebbe qualcosa da togliere
      const would = replace ? p.replaced : repo.previewImport(d, accountId, rows, endBalance, true).replaced;
      return { p, would };
    } catch {
      return null;
    }
  }, [accountId, rows, endBalance?.date, endBalance?.balance_cents, replace]);
  if (!data) return null;
  const { p, would } = data;
  const delta = p.balanceAfter - p.balanceBefore;
  const gone = would?.removed ?? [];
  return (
    <div className="notice import-preview" aria-live="polite">
      <h3>Prima di confermare</h3>
      <p>
        Saldo del conto: <Money cents={p.balanceBefore} currency={currency} /> → <b><Money cents={p.balanceAfter} currency={currency} /></b>
        {delta !== 0 ? <> (<Money cents={delta} currency={currency} signed />)</> : ' (invariato)'}
      </p>
      <ul className="plain">
        <li><b>{p.inserted}</b> {p.inserted === 1 ? 'movimento nuovo' : 'movimenti nuovi'} su {p.total} righe</li>
        {p.already > 0 && <li>{p.already === 1 ? '1 già importato prima: saltato' : `${p.already} già importati prima: saltati`}</li>}
        {p.moved > 0 && <li>{p.moved === 1 ? '1 già presente su un altro conto (l’avevi spostato): saltato' : `${p.moved} già presenti su un altro conto (li avevi spostati): saltati`}</li>}
        {p.merged > 0 && <li><b>{p.merged}</b> {p.merged === 1 ? 'era già scritto' : 'erano già scritti'}: {p.merged === 1 ? 'lo unisco' : 'li unisco'} io, tengo le tue categorie e note</li>}
        {!!p.replaced?.pending.length && <li>{p.replaced.pending.length === 1 ? '1 scritta a mano negli ultimi giorni resta' : `${p.replaced.pending.length} scritte a mano negli ultimi giorni restano`}: la banca potrebbe registrarl{p.replaced.pending.length === 1 ? 'a' : 'e'} più tardi</li>}
        {!!p.replaced?.linked.length && <li>{p.replaced.linked.length === 1 ? '1 voce a mano non è nel file ma resta' : `${p.replaced.linked.length} voci a mano non sono nel file ma restano`}, perché collegat{p.replaced.linked.length === 1 ? 'a' : 'e'} a giroconti, rate, prestiti o scontrini</li>}
        {p.doubts > 0 && <li>{p.doubts === 1 ? '1 forse l’hai già scritto' : `${p.doubts} forse li hai già scritti`}: te lo chiedo dopo l’import</li>}
        {p.duplicates > 0 && (
          <li>
            {p.duplicates} {p.duplicates === 1 ? 'sembra uguale' : 'sembrano uguali'} a movimenti che hai già: finiscono in «Da rivedere»
            {p.safeDuplicates > 0 ? `, ${p.safeDuplicates === p.duplicates ? 'tutti' : p.safeDuplicates} da unire con un tocco` : ''}
          </li>
        )}
        {p.older > 0 && fixedDate && (
          <li>{p.older} del {formatDate(fixedDate)} o precedenti: vanno nello storico e nei grafici, non cambiano il saldo di oggi</li>
        )}
        {p.fileBalance && (
          <li className="muted">Il saldo segue quello {typed ? 'che hai scritto' : 'scritto nel file'} al {formatDate(p.fileBalance.date)}: <Money cents={p.fileBalance.cents} currency={currency} />.</li>
        )}
      </ul>
      {gone.length > 0 && (
        <div className="replace-box">
          <label className="check">
            <input type="checkbox" checked={replace} onChange={(e) => onReplace(e.target.checked)} />
            <span>Togli {gone.length === 1 ? '1 voce scritta a mano che la banca non ha' : `${gone.length} voci scritte a mano che la banca non ha`}</span>
          </label>
          {partial && <p className="small">Il file sembra un elenco di soli bonifici: per questo la scelta è spenta. Accendila solo se contiene tutti i movimenti.</p>}
          <details className="small">
            <summary>Vedi quali</summary>
            <ul className="plain">
              {gone.map((g, i) => <li key={i}>{formatDate(g.date)} · {g.description || 'senza descrizione'} · <Money cents={g.amount_cents} currency={currency} /></li>)}
            </ul>
          </details>
        </div>
      )}
      {p.inserted === 0 && p.merged === 0 && <p className="small">Niente di nuovo da aggiungere: questo file è già tutto in Quadra.</p>}
    </div>
  );
}
