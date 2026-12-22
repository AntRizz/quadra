// Buoni pasto trovati nel file importato (Satispay): da quale conto scalarli e cosa cambierà.
import { formatDate } from '../domain/dates';
import type { AccountWithBalance } from '../domain/repo';
import { previewVoucherRows, type VoucherImportSummary } from '../domain/voucherImport';
import { buoni } from '../domain/vouchers';
import type { ParsedVoucherRow } from '../import/mapping';
import type { Tab } from './App';
import { Field, Money, Picker, useQuery } from './common';

const righe = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

export function VoucherImportBox({ rows, accounts, accountId, onChange, go }: {
  rows: ParsedVoucherRow[];
  accounts: AccountWithBalance[];
  accountId: number | null;
  onChange: (id: number | null) => void;
  go: (t: Tab) => void;
}) {
  const s = useQuery((d) => (accountId ? previewVoucherRows(d, accountId, rows) : null), [accountId, rows]);
  return (
    <div className="notice import-preview" aria-live="polite">
      <h3>Buoni pasto nel file</h3>
      {!accounts.length ? (
        <>
          <p className="small">{righe(rows.length, 'riga usa', 'righe usano')} buoni pasto, ma non hai un conto di buoni. Se lo crei con i buoni che hai oggi, dai prossimi import li scalo da solo.</p>
          <button type="button" className="btn small" onClick={() => go('conti')}>Vai ai conti</button>
        </>
      ) : (
        <>
          <Field label="Scala i buoni da" group>
            <Picker<number | null>
              value={accountId}
              onChange={onChange}
              title="Scala i buoni da"
              options={[...accounts.map((a) => ({ value: a.id as number | null, label: a.name })), { value: null, label: 'Non scalarli' }]}
            />
          </Field>
          {s && <ul className="plain"><VoucherImportLines s={s} /></ul>}
        </>
      )}
    </div>
  );
}

/** Le voci del riepilogo dei buoni: prima di confermare e, con `done`, a import fatto. */
export function VoucherImportLines({ s, done }: { s: VoucherImportSummary; done?: boolean }) {
  return (
    <>
      {s.spent.rows > 0 && <li><b>{buoni(s.spent.count)}</b> {done ? (s.spent.count === 1 ? 'scalato' : 'scalati') : 'da scalare'} ({righe(s.spent.rows, 'pagamento', 'pagamenti')})</li>}
      {s.loaded.rows > 0 && <li><b>{buoni(s.loaded.count)}</b> {done ? (s.loaded.count === 1 ? 'aggiunto' : 'aggiunti') : 'da aggiungere'}, arrivati o restituiti</li>}
      {s.matched > 0 && <li>{righe(s.matched, 'riga che avevi già segnato a mano: non la conto', 'righe che avevi già segnato a mano: non le conto')} due volte</li>}
      {s.already > 0 && <li>{righe(s.already, 'riga già importata prima: saltata', 'righe già importate prima: saltate')}</li>}
      {s.older && <li>{righe(s.older.rows, 'riga', 'righe')} fino al {formatDate(s.older.date)}: già {s.older.rows === 1 ? 'compresa' : 'comprese'} nei buoni che avevi contato</li>}
      <li>{s.account_name}: {buoni(s.before)} → <b>{buoni(s.after)}</b></li>
      {s.failed.length > 0 && (
        <li>
          {righe(s.failed.length, 'riga non scalata', 'righe non scalate')}:
          <ul className="plain">
            {s.failed.slice(0, 10).map((f, i) => (
              <li key={i}>
                {formatDate(f.date)} · {f.description || '(senza descrizione)'} <Money cents={f.cents} signed />: {f.reason === 'pochi' ? 'non hai abbastanza buoni' : 'l’importo non corrisponde a buoni interi'}
              </li>
            ))}
            {s.failed.length > 10 && <li>e altre {s.failed.length - 10}</li>}
          </ul>
          Carica i buoni che mancano o correggi il valore del buono nel conto, poi importa di nuovo lo stesso file: entrano solo queste.
        </li>
      )}
    </>
  );
}
