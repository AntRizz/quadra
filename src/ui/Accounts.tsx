import { useState } from 'react';
import { AccountDot, Empty, Field, Money, Picker, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery } from './common';
import * as repo from '../domain/repo';
import { ACCOUNT_KINDS, type AccountKind, type Scope } from '../domain/types';
import { businessProfile } from '../domain/business';
import { GoalsSection, LoansSection } from './Wealth';
import { PropertiesSection } from './Fisco';
import { PeopleSection } from './People';
import { InvestmentsSection } from './Investments';
import { marketValue } from '../domain/investRepo';
import { formatDate, todayIso } from '../domain/dates';

const INSTITUTIONS = ['Revolut', 'Satispay', 'BBVA', 'Poste Italiane', 'Scalable Capital', 'PayPal', 'Intesa Sanpaolo', 'UniCredit', 'BPER', 'Banco BPM', 'Crédit Agricole', 'Fineco', 'Altra banca'];

export function Accounts() {
  const accounts = useQuery((db) => repo.listAccounts(db, true).map((a) => (a.kind === 'investimenti' ? { ...a, balance_cents: marketValue(db, a) } : a)));
  const [editing, setEditing] = useState<repo.AccountWithBalance | 'new' | null>(null);
  const hasImpresa = accounts.some((a) => a.scope === 'impresa');
  return (
    <section className="page">
      <div className="page-head">
        <h1>Conti</h1>
        <button className="btn primary" onClick={() => setEditing('new')}>+ Nuovo conto</button>
      </div>
      {!accounts.length && <Empty>Aggiungi il primo conto: conto corrente, carta, Revolut, PayPal, contanti…</Empty>}
      {(hasImpresa ? (['casa', 'impresa'] as const) : (['casa'] as const)).map((sc) => {
        const list = accounts.filter((a) => !hasImpresa || (a.scope ?? 'casa') === sc);
        const total = list.filter((a) => !a.archived && a.currency === 'EUR').reduce((t, a) => t + a.balance_cents, 0);
        return (
          <div key={sc}>
            {hasImpresa && <div className="day-head acc-group"><span>{sc === 'casa' ? '🏠 Casa' : '🚜 Impresa'}</span><Money cents={total} /></div>}
            <ul className="list card">
              {list.map((a) => (
                <li key={a.id}>
                  <button className={`row ${a.archived ? 'archived' : ''}`} onClick={() => setEditing(a)}>
                    <div>
                      <div className="row-title"><AccountDot color={a.color} />{a.name}{a.archived ? ' (archiviato)' : ''}</div>
                      <div className="row-sub">{a.note ? `${a.note} · ` : ''}{ACCOUNT_KINDS.find((k) => k.value === a.kind)?.label}{a.institution ? ` · ${a.institution}` : ''} · {a.tx_count} movimenti</div>
                    </div>
                    <Money cents={a.balance_cents} currency={a.currency} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {hasImpresa && (
        <div className="day-head acc-group"><span>Insieme</span><Money cents={accounts.filter((a) => !a.archived && a.currency === 'EUR').reduce((t, a) => t + a.balance_cents, 0)} /></div>
      )}
      <InvestmentsSection />
      <LoansSection />
      <GoalsSection />
      <PropertiesSection />
      <PeopleSection />
      {editing && <AccountEditor account={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function AccountEditor({ account, onClose }: { account: repo.AccountWithBalance | null; onClose: () => void }) {
  const { db } = useApp();
  const [name, setName] = useState(account?.name ?? '');
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? 'conto');
  const [institution, setInstitution] = useState(account?.institution ?? '');
  const [currency, setCurrency] = useState(account?.currency ?? 'EUR');
  const [opening, setOpening] = useState(account ? centsToInput(account.opening_balance_cents) : '0,00');
  const [openingDate, setOpeningDate] = useState(account?.opening_date ?? '');
  const [archived, setArchived] = useState(!!account?.archived);
  const [scope, setScope] = useState<Scope>(account?.scope ?? 'casa');
  const [color, setColor] = useState(account?.color ?? '');
  const [note, setNote] = useState(account?.note ?? '');
  const hasBiz = useQuery((d) => businessProfile(d) != null);
  const [error, setError] = useState<string | null>(null);

  function save() {
    if (!name.trim()) return setError('Dai un nome al conto.');
    const cents = inputToCents(opening);
    if (cents == null) return setError('Saldo iniziale non valido (es. 1250,00 oppure -30,00).');
    const data = { name, kind, institution: institution || null, currency, opening_balance_cents: cents, opening_date: openingDate || null, scope, color: color || null, note };
    if (account) repo.updateAccount(db, account.id, { ...data, archived });
    else repo.createAccount(db, data);
    onClose();
  }

  function remove() {
    if (!account) return;
    if (!window.confirm(`Eliminare "${account.name}" e i suoi ${account.tx_count} movimenti? Non si può annullare.`)) return;
    repo.deleteAccount(db, account.id);
    onClose();
  }

  return (
    <Sheet title={account ? 'Modifica conto' : 'Nuovo conto'} onClose={onClose}>
      <Field label="Nome">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Conto BBVA, Revolut, Contanti" />
      </Field>
      <Field label="Tipo">
        <Picker value={kind} onChange={setKind} title="Tipo di conto" options={ACCOUNT_KINDS.map((k) => ({ value: k.value, label: k.label }))} />
      </Field>
      <div className="grid2">
        <Field label="A cosa serve" hint="Facoltativo, es. Spese, Domiciliazioni, Cuscinetto.">
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Field label="Colore">
          <span className="color-pick">
            <input type="color" value={color || '#888888'} onChange={(e) => setColor(e.target.value)} aria-label="Colore del conto" />
            {color && <button type="button" className="btn small" onClick={() => setColor('')}>Nessuno</button>}
          </span>
        </Field>
      </div>
      <Field label="Istituto">
        <input list="institutions" value={institution} onChange={(e) => setInstitution(e.target.value)} />
        <datalist id="institutions">
          {INSTITUTIONS.map((i) => <option key={i} value={i} />)}
        </datalist>
      </Field>
      <div className="grid2">
        <Field label="Saldo iniziale" hint="Il saldo prima del primo movimento che importerai.">
          <input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} />
        </Field>
        <Field label="Alla data">
          <input type="date" value={openingDate} onChange={(e) => setOpeningDate(e.target.value)} />
        </Field>
      </div>
      {account && account.kind !== 'investimenti' && <RealBalance account={account} onDone={onClose} />}
      {(hasBiz || scope === 'impresa') && (
        <Field label="Di chi è" group>
          <Segmented label="Di chi è" value={scope} onChange={setScope} options={[{ value: 'casa', label: '🏠 Casa' }, { value: 'impresa', label: '🚜 Impresa' }]} />
        </Field>
      )}
      <Field label="Valuta" group>
        <Segmented label="Valuta" value={currency} onChange={setCurrency} options={['EUR', 'USD', 'GBP', 'CHF'].map((c) => ({ value: c, label: c }))} />
      </Field>
      {account && (
        <label className="check">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archiviato (conto chiuso: nascosto dal cruscotto)
        </label>
      )}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {account && <button className="btn danger" onClick={remove}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

/**
 * Saldo vero letto nell'app della banca: il conto si allinea a questo (si corregge il saldo iniziale).
 * Serve quando il file della banca non riporta il saldo o copre solo gli ultimi mesi.
 */
function RealBalance({ account, onDone }: { account: repo.AccountWithBalance; onDone: () => void }) {
  const { db, toast } = useApp();
  const [value, setValue] = useState('');
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState<string | null>(null);
  const now = useQuery((d) => repo.balanceAt(d, account.id, date), [account.id, date]);
  function apply() {
    const cents = inputToCents(value);
    if (cents == null || !date) return setError('Scrivi il saldo come nella banca (es. 1250,00).');
    const adj = repo.setBalanceOn(db, account.id, date, cents);
    toast(adj ? `Saldo allineato: saldo iniziale corretto di ${centsToInput(adj)} €.` : 'Il saldo coincideva già.');
    onDone();
  }
  return (
    <details className="card soft">
      <summary>Allinea al saldo della banca</summary>
      <p className="small muted">Per il {formatDate(date)} Quadra calcola <Money cents={now} />. Se nell&rsquo;app della banca leggi un saldo diverso, scrivilo qui: il conto si allinea e resta allineato anche se poi importi file più vecchi.</p>
      <div className="grid2">
        <Field label="Saldo nella banca">
          <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="es. 1250,00" />
        </Field>
        <Field label="Alla data">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn" onClick={apply}>Allinea il saldo</button>
    </details>
  );
}
