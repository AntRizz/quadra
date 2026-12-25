import { Ic } from './icons';
import { ChevronLeft } from 'lucide-react';
import { FileUp } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AccountSelect, Empty, Field, Money, Picker, Segmented, useApp, useQuery, Help } from './common';
import * as repo from '../domain/repo';
import { matchPlans, type MatchResult } from '../domain/planRepo';
import { autoMerge } from '../domain/autoMerge';
import { MergeDoubts, MergedList } from './MergedDuplicates';
import { matchPeople } from '../domain/peopleRepo';
import { linkManualSubscriptions } from '../domain/subscriptions';
import { type ParsedRow, applyMapping, detectMapping, fileBalance, fixZeroAmountColumn, refineMapping, headerLabels, headerSignature, zeroAmountCheck, type ColumnMapping, type Grid } from '../import/mapping';
import { readBankFile } from '../import/readers';
import type { StructuredResult } from '../import/structured';
import { formatDate, formatMonth } from '../domain/dates';
import type { Tab } from './App';
import { SafeDuplicatesButton } from './Transactions';
import { pickerAccept } from '../platform/ios';
import { maybeAskReview } from '../platform/review';
import { MatchDoubts } from './MatchDoubts';
import { importVoucherRows, suggestVoucherAccount, type VoucherImportSummary } from '../domain/voucherImport';
import { VoucherImportBox, VoucherImportLines } from './VoucherImport';

export function ImportPage({ go, incoming = null }: { go: (t: Tab) => void; incoming?: File | null }) {
  const { db, toast } = useApp();
  const accounts = useQuery((d) => repo.listAccounts(d));
  const batches = useQuery((d) => repo.listImportBatches(d));
  // con un solo conto non c'è niente da scegliere
  const [accountId, setAccountId] = useState<number | null>(() => (accounts.length === 1 ? accounts[0].id : null));
  const [fileName, setFileName] = useState('');
  const [grid, setGrid] = useState<Grid | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [structured, setStructured] = useState<StructuredResult | null>(null);
  const [summary, setSummary] = useState<(repo.ImportSummary & { matched?: MatchResult; people?: number; vouchers?: VoucherImportSummary | null }) | null>(null);

  const account = accounts.find((a) => a.id === accountId);
  // saldo già fissato nel conto (scritto nella configurazione, da un file o dalla banca)
  const fixedDate = useQuery((d) => (accountId ? repo.anchorDate(d, accountId) : null), [accountId, summary?.batchId]);

  async function onFile(f: File | undefined) {
    setError(null);
    setSummary(null);
    setStructured(null);
    if (!f) return;
    try {
      const read = await readBankFile(f);
      setFileName(f.name);
      if (read.kind === 'structured') {
        setGrid(null);
        setMapping(null);
        setStructured(read.res);
        if (!read.res.rows.length) setError(`File ${read.res.format} letto, ma senza movimenti contabilizzati.`);
        return;
      }
      const g = read.grid;
      setGrid(g);
      const saved = account?.import_profile ? (JSON.parse(account.import_profile) as ColumnMapping) : null;
      const savedOk = saved && g[saved.headerRow] && Math.max(saved.date, ...(saved.description ?? [0])) < g[saved.headerRow].length;
      const detected = detectMapping(g);
      // La mappatura salvata vale solo per lo stesso tipo di file; se manca l'impronta, prevale il riconoscimento automatico.
      const sameFile = saved?.headerSig ? headerSignature(g, saved.headerRow) === saved.headerSig : !detected;
      const m = savedOk && sameFile ? saved : detected;
      // la mappatura salvata ha già le scelte dell'utente (es. segni invertiti): solo il controllo degli zeri
      setMapping(m ? (m === saved ? fixZeroAmountColumn(g, m) : refineMapping(g, m)) : blankMapping(g));
      if (!m) setError('Non ho riconosciuto le colonne da solo: indicale qui sotto.');
    } catch (e) {
      setGrid(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // file arrivato da "Condividi → Quadra": si legge appena è scelto il conto
  const [pendingFile, setPendingFile] = useState<File | null>(incoming);
  useEffect(() => {
    if (!pendingFile || !accountId) return;
    const f = pendingFile;
    setPendingFile(null);
    void onFile(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingFile, accountId]);

  const parsed = useMemo(() => (grid && mapping ? applyMapping(grid, mapping) : null), [grid, mapping]);
  const zero = useMemo(() => (grid && mapping && parsed ? zeroAmountCheck(grid, mapping, parsed.rows) : null), [grid, mapping, parsed]);
  const fileBal = useMemo(() => (grid && mapping && parsed ? fileBalance(grid, mapping, parsed.rows) : null), [grid, mapping, parsed]);

  // buoni pasto nel file: il conto a buoni da cui scalarli (scelto, ricordato o proposto)
  const mealAccounts = accounts.filter((a) => a.voucher === 'pasto' && a.id !== accountId);
  const suggestedVoucherAcc = useQuery((d) => (accountId ? suggestVoucherAccount(d, accountId) : null), [accountId]);
  const chosenVoucherAcc = mapping?.voucherAccount;
  const voucherAcc = !parsed?.vouchers.length || chosenVoucherAcc === null
    ? null
    : mealAccounts.find((a) => a.id === chosenVoucherAcc)?.id ?? suggestedVoucherAcc;
  // le righe pagate solo con i buoni non sono "non importate" se i buoni si scalano
  const voucherRowsRead = new Set(voucherAcc ? parsed?.vouchers.map((r) => r.sourceRow) : []);
  const skipped = parsed?.skipped.filter((k) => !voucherRowsRead.has(k.row)) ?? [];

  function doImport() {
    if (!accountId || !parsed || !mapping) return;
    // euro e buoni entrano insieme: "Annulla" toglie tutti e due
    const { s0, auto, vouchers } = db.transaction(() => {
      const s0 = repo.importRows(db, accountId, parsed.rows, fileName, fileBal);
      const auto = autoMerge(db, s0.batchId);
      return { s0, auto, vouchers: voucherAcc ? importVoucherRows(db, voucherAcc, parsed.vouchers, s0.batchId) : null };
    });
    const ids = [...db.all<{ id: number }>('SELECT id FROM transactions WHERE import_batch_id = ? AND account_id = ?', [s0.batchId, accountId]).map((r) => r.id), ...auto.kept];
    const s = { ...s0, inserted: s0.inserted - auto.bankRows, vouchers, matched: matchPlans(db, ids), people: matchPeople(db, ids) };
    repo.saveImportProfile(db, accountId, { ...mapping, headerSig: grid ? headerSignature(grid, mapping.headerRow) : undefined });
    setSummary(s);
    setGrid(null);
    const subsLinked = linkManualSubscriptions(db);
    toast(`Importati ${s.inserted} movimenti.${subsLinked ? ` Riconosciuti ${subsLinked === 1 ? '1 abbonamento o contratto inserito' : `${subsLinked} abbonamenti o contratti inseriti`} a mano.` : ''}`);
    if (s.inserted > 0) setTimeout(() => void maybeAskReview(), 2500);
  }

  function doImportStructured() {
    if (!accountId || !structured) return;
    const { s0, auto } = db.transaction(() => {
      const s0 = repo.importRows(db, accountId, structured.rows, fileName, structured.endBalance ?? undefined);
      return { s0, auto: autoMerge(db, s0.batchId) };
    });
    const ids = [...db.all<{ id: number }>('SELECT id FROM transactions WHERE import_batch_id = ?', [s0.batchId]).map((r) => r.id), ...auto.kept];
    const s = { ...s0, inserted: s0.inserted - auto.bankRows, matched: matchPlans(db, ids), people: matchPeople(db, ids) };
    setSummary(s);
    setStructured(null);
    const subsLinked = linkManualSubscriptions(db);
    toast(`Importati ${s.inserted} movimenti.${subsLinked ? ` Riconosciuti ${subsLinked === 1 ? '1 abbonamento o contratto inserito' : `${subsLinked} abbonamenti o contratti inseriti`} a mano.` : ''}`);
    if (s.inserted > 0) setTimeout(() => void maybeAskReview(), 2500);
  }

  if (!accounts.length) {
    return (
      <section className="page">
        <div className="page-head"><button type="button" className="back-link" onClick={() => go('movimenti')}><ChevronLeft size={18} strokeWidth={1.8} aria-hidden="true" />Movimenti</button></div>
      <h1>Importa movimenti</h1>
        <div className="card">
          <p>Prima crea il conto in cui importare i movimenti.</p>
          <button className="btn primary" onClick={() => go('conti')}>Aggiungi un conto</button>
        </div>
      </section>
    );
  }

  return (
    <section className="page">
      <div className="page-head"><button type="button" className="back-link" onClick={() => go('movimenti')}><ChevronLeft size={18} strokeWidth={1.8} aria-hidden="true" />Movimenti</button></div>
      <h1>Importa movimenti</h1>
      <div className="card">
        <div className="help-inline"><Help>Il file viene letto solo su questo telefono: non viene caricato da nessuna parte.</Help></div>
        {pendingFile && <p className="ok-note">Ho ricevuto <b>{pendingFile.name}</b>: scegli il conto e lo leggo.</p>}
        <Field label="1. In quale conto?" group>
          <AccountSelect value={accountId} onChange={(id) => { setAccountId(id); setGrid(null); setStructured(null); setSummary(null); }} placeholder="Scegli il conto" buttons />
        </Field>
        {accountId && (
          <Field label="2. File della banca" hint="CSV, Excel (.xlsx) o estratto conto standard CAMT.053 (XML), MT940, OFX, QIF. Dal sito o dall'app della banca: lista movimenti, esporta.">
            <span className="file-btn">
              <input type="file" accept={pickerAccept('.csv,.txt,.xlsx,.xls,.xml,.ofx,.qfx,.qif,.camt,.053,.sta,.mt940,.940,text/csv,text/xml,application/xml')} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
              <span className="file-btn-face" aria-hidden="true"><Ic i={FileUp} /> {fileName && (grid || structured) ? fileName : 'Scegli il file'}</span>
            </span>
          </Field>
        )}
        {error && <p className="error">{error}</p>}
      </div>

      {grid && mapping && parsed && (
        <div className="card">
          <h2>3. Controlla le colonne</h2>
          <MappingEditor grid={grid} mapping={mapping} onChange={setMapping} />
          <h3>Anteprima</h3>
          <p className="small">
            {parsed.rows.length} movimenti letti{skipped.length ? `, ${skipped.length} righe non importate` : ''}.
          </p>
          {skipped.length > 0 && (
            <details className="small">
              <summary>Perché alcune righe non vengono importate</summary>
              <div className="help-inline"><Help>Operazioni annullate, rifiutate o in sospeso (riconosciute dalla colonna stato) non hanno mosso denaro, quindi non contano nel saldo. Le altre sono righe senza data o importo leggibili.</Help></div>
              <ul className="plain">
                {skipped.slice(0, 20).map((k) => (
                  <li key={k.row}>Riga {k.row}: {k.reason}{grid[k.row - 1] ? ` · ${headerLabels(grid, k.row - 1).filter((_, i) => mapping.description.includes(i) || i === mapping.amount).join(' · ')}` : ''}</li>
                ))}
              </ul>
            </details>
          )}
          <ul className="list preview">
            {parsed.rows.slice(0, 8).map((r) => (
              <li key={r.sourceRow} className="row">
                <div>
                  <div className="row-title">{r.description || '(senza descrizione)'}</div>
                  <div className="row-sub">{formatDate(r.date)}{r.currency && r.currency !== (account?.currency ?? 'EUR') ? ` · ${r.currency}` : ''}</div>
                </div>
                <Money cents={r.amount_cents} signed />
              </li>
            ))}
          </ul>
          {fileBal && (
            <p className="small muted">Saldo nel file: <Money cents={fileBal.balance_cents} /> al {formatDate(fileBal.date)}. Dopo l&rsquo;import il conto avrà questo saldo.</p>
          )}
          {mapping.invertSign && parsed.rows.length > 0 && parsed.rows.every((r) => r.amount_cents <= 0) && (
            <div className="help-inline"><Help>Nel file gli importi sono tutti positivi ma sono pagamenti fatti: li leggo come uscite. Se non è così, togli «Inverti i segni».</Help></div>
          )}
          {zero && zero.zeros > 0 && (
            <p className="warn">
              {zero.zeros} movimenti risultano con importo 0{zero.sample != null ? ` (nella colonna scelta c'è «${zero.sample}»)` : ''}. Controlla che la colonna Importo sia quella giusta prima di importare.
            </p>
          )}
          {parsed.rows.some((r) => r.currency && r.currency !== (account?.currency ?? 'EUR')) && (
            <p className="warn">Alcune righe sono in una valuta diversa da quella del conto: verranno importate con l&rsquo;importo originale.</p>
          )}
          <ImportPreviewBox accountId={accountId} rows={parsed.rows} endBalance={fileBal} fixedDate={fixedDate} currency={account?.currency} />
          {parsed.vouchers.length > 0 && (
            <VoucherImportBox rows={parsed.vouchers} accounts={mealAccounts} accountId={voucherAcc} onChange={(id) => setMapping({ ...mapping, voucherAccount: id })} go={go} />
          )}
          <button className="btn primary wide" disabled={!parsed.rows.length && !voucherAcc} onClick={doImport}>
            Conferma: importa in {account?.name}
          </button>
        </div>
      )}

      {structured && structured.rows.length > 0 && (
        <div className="card">
          <h2>3. Controlla l&rsquo;anteprima</h2>
          <p className="small">
            Formato <strong>{structured.format}</strong> riconosciuto: le colonne non servono. {structured.rows.length} movimenti letti
            {structured.skipped.length ? `, ${structured.skipped.length} non importati (non contabilizzati o illeggibili)` : ''}.
          </p>
          {structured.endBalance && (
            <p className="small muted">Saldo finale nel file: <Money cents={structured.endBalance.balance_cents} /> al {formatDate(structured.endBalance.date)}.</p>
          )}
          {structured.currency && structured.currency !== (account?.currency ?? 'EUR') && (
            <p className="warn">Il file è in {structured.currency}, il conto in {account?.currency ?? 'EUR'}: controlla di aver scelto il conto giusto.</p>
          )}
          <ul className="list preview">
            {structured.rows.slice(0, 8).map((r) => (
              <li key={r.sourceRow} className="row">
                <div>
                  <div className="row-title">{r.description || '(senza descrizione)'}</div>
                  <div className="row-sub">{formatDate(r.date)}</div>
                </div>
                <Money cents={r.amount_cents} signed />
              </li>
            ))}
          </ul>
          <ImportPreviewBox accountId={accountId} rows={structured.rows} endBalance={structured.endBalance ?? null} fixedDate={fixedDate} currency={account?.currency} />
          <button className="btn primary wide" onClick={doImportStructured}>
            Conferma: importa in {account?.name}
          </button>
        </div>
      )}

      {summary && (
        <div className="card soft">
          <h2>Fatto</h2>
          <ul className="plain">
            <li>{summary.inserted} movimenti nuovi</li>
            <li>{summary.duplicates} già presenti, saltati{summary.moved ? ` (${summary.moved} spostati su un altro conto)` : ''}</li>
            <li>{summary.categorized} categorizzati automaticamente</li>
            <li>{summary.transfers} giroconti riconosciuti</li>
            {summary.vouchers && <VoucherImportLines s={summary.vouchers} done />}
            {summary.matched && summary.matched.reminders + summary.matched.installments > 0 && (
              <li>
                {summary.matched.installments ? `${summary.matched.installments} rate di mutui o prestiti` : ''}
                {summary.matched.installments && summary.matched.reminders ? ' e ' : ''}
                {summary.matched.reminders ? `${summary.matched.reminders} scadenze` : ''} riconosciute come pagate
              </li>
            )}
            {!!summary.matched?.doubts && <li>{summary.matched.doubts === 1 ? '1 movimento' : `${summary.matched.doubts} movimenti`} da confermare: sono indeciso, guarda qui sotto</li>}
            {!!summary.people && <li>{summary.people} restituzioni di prestiti tra persone riconosciute</li>}
            {summary.older && (
              <li>
                {summary.older.count === 1 ? '1 movimento è' : `${summary.older.count} movimenti sono`} del {formatDate(summary.older.date)} o precedenti, già compresi nel saldo fissato a quella data: {summary.older.count === 1 ? 'è entrato' : 'sono entrati'} nello storico e nei grafici, il saldo di oggi non è cambiato.
              </li>
            )}
            {summary.balance && (
              <li>
                Saldo al {formatDate(summary.balance.date)} secondo il file: <Money cents={summary.balance.file_cents} />
                {summary.balance.adjusted_cents === 0 ? (summary.balance.after_cents === summary.balance.file_cents ? ', coincide con quello calcolato.' : '.') : <> (calcolato <Money cents={summary.balance.app_cents} />): saldo iniziale del conto corretto di <Money cents={summary.balance.adjusted_cents} signed />.</>}
                {summary.balance.after_cents !== summary.balance.file_cents && (
                  <> Il conto resta allineato al saldo del file più recente (al {formatDate(summary.balance.aligned_to)}): a questa data risulta <Money cents={summary.balance.after_cents} />, differenza <Money cents={summary.balance.file_cents - summary.balance.after_cents} signed />. Di solito vuol dire che mancano dei movimenti tra i due file.</>
                )}
              </li>
            )}
          </ul>
          <div className="actions left">
            <SafeDuplicatesButton batchId={summary.batchId} />
            <button className="btn" onClick={() => go('movimenti')}>Vai ai movimenti</button>
          </div>
        </div>
      )}
      {summary && <MergedList batchId={summary.batchId} />}
      {summary && <MergeDoubts />}
      {summary && <MatchDoubts />}

      <div className="card">
        <h2>Import recenti</h2>
        <RecentImports batches={batches} />
      </div>
    </section>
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
  const merges = useQuery((d) => new Map(d.all<{ b: number; n: number }>('SELECT batch_id AS b, COUNT(*) AS n FROM merge_log GROUP BY batch_id').map((r) => [r.b, r.n])));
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
        {!!merges.get(b.id) && <button className="link small" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? null : b.id)}>{open === b.id ? 'Nascondi le unioni' : `Vedi cosa ho unito (${merges.get(b.id)})`}</button>}
        {open === b.id && <MergedList batchId={b.id} />}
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
function ImportPreviewBox({ accountId, rows, endBalance, fixedDate, currency }: {
  accountId: number | null;
  rows: ParsedRow[];
  endBalance: { date: string; balance_cents: number } | null;
  fixedDate: string | null;
  currency?: string;
}) {
  const p = useQuery((d) => {
    if (!accountId || !rows.length) return null;
    try {
      return repo.previewImport(d, accountId, rows, endBalance);
    } catch {
      return null;
    }
  }, [accountId, rows, endBalance?.date, endBalance?.balance_cents]);
  if (!p) return null;
  const delta = p.balanceAfter - p.balanceBefore;
  return (
    <div className="notice import-preview" aria-live="polite">
      <h3>Prima di confermare</h3>
      <ul className="plain">
        <li><b>{p.inserted}</b> {p.inserted === 1 ? 'movimento nuovo' : 'movimenti nuovi'} su {p.total} righe</li>
        {p.already > 0 && <li>{p.already === 1 ? '1 già importato prima: saltato' : `${p.already} già importati prima: saltati`}</li>}
        {p.moved > 0 && <li>{p.moved === 1 ? '1 già presente su un altro conto (l’avevi spostato): saltato' : `${p.moved} già presenti su un altro conto (li avevi spostati): saltati`}</li>}
        {p.merged > 0 && <li><b>{p.merged}</b> {p.merged === 1 ? 'era già scritto' : 'erano già scritti'}: {p.merged === 1 ? 'lo unisco' : 'li unisco'} io, tengo le tue categorie e note</li>}
        {p.doubts > 0 && <li>{p.doubts === 1 ? '1 forse l’hai già scritto' : `${p.doubts} forse li hai già scritti`}: te lo chiedo dopo l’import</li>}
        {p.duplicates > 0 && (
          <li>
            {p.duplicates} {p.duplicates === 1 ? 'sembra uguale' : 'sembrano uguali'} a movimenti che hai già (scritti a mano o da un altro file): finiscono in «Da rivedere»
            {p.safeDuplicates > 0 ? `, ${p.safeDuplicates === p.duplicates ? 'tutti' : p.safeDuplicates} da unire con un tocco` : ''}
          </li>
        )}
        {p.older > 0 && fixedDate && (
          <li>{p.older} del {formatDate(fixedDate)} o precedenti: vanno nello storico e nei grafici, non cambiano il saldo di oggi</li>
        )}
        <li>
          Saldo del conto: <Money cents={p.balanceBefore} currency={currency} /> → <b><Money cents={p.balanceAfter} currency={currency} /></b>
          {delta !== 0 ? <> (<Money cents={delta} currency={currency} signed />)</> : ' (invariato)'}
        </li>
        {p.fileBalance && (
          <li className="muted">Il saldo segue quello scritto nel file al {formatDate(p.fileBalance.date)}: <Money cents={p.fileBalance.cents} currency={currency} />.</li>
        )}
      </ul>
      {p.inserted === 0 && <p className="small">Niente di nuovo da aggiungere: questo file è già tutto in Quadra.</p>}
    </div>
  );
}
