import { accountColor } from '../domain/overview';
import { useState } from 'react';
import { Empty, Field, Money, Picker, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery, AddButton } from './common';
import * as repo from '../domain/repo';
import { ACCOUNT_KINDS, isValued, LIQUID_KINDS, liquidByDefault, type AccountKind, type Scope } from '../domain/types';
import { GoalsSection, LoansSection } from './Wealth';
import { PropertiesSection } from './Properties';
import { PeopleSection } from './People';
import { InvestmentsSection } from './Investments';
import { marketValue } from '../domain/investRepo';
import { formatDate, todayIso } from '../domain/dates';
import { AccountKindIcon } from './icons';
import { usePlus } from './plusAction';
import { VoucherPanel, canBeVouchers } from './Vouchers';
import * as vouchers from '../domain/vouchers';
import type { VoucherMode } from '../domain/types';

const INSTITUTIONS = ['Revolut', 'Satispay', 'BBVA', 'Poste Italiane', 'Scalable Capital', 'PayPal', 'Intesa Sanpaolo', 'UniCredit', 'BPER', 'Banco BPM', 'Crédit Agricole', 'Fineco', 'Altra banca'];

// Gruppi semplici: cosa puoi spendere, cosa hai messo da parte, cosa è vincolato.
const GROUPS: { key: string; label: string; kinds: AccountKind[] }[] = [
  { key: 'liquidi', label: 'Da spendere', kinds: ['conto', 'carta', 'prepagata', 'pagamenti', 'contanti'] },
  { key: 'buoni', label: 'Buoni e welfare', kinds: ['buoni'] },
  { key: 'risparmio', label: 'Risparmi e investimenti', kinds: ['risparmio', 'investimenti'] },
  { key: 'previdenza', label: 'Previdenza', kinds: ['previdenza'] },
];

export function Accounts() {
  const accounts = useQuery((db) => repo.listAccounts(db, true).map((a) => (isValued(a.kind) ? { ...a, balance_cents: marketValue(db, a) } : a)));
  const [editing, setEditing] = useState<repo.AccountWithBalance | 'new' | null>(null);
  usePlus('Conto', 'Crea un conto', () => setEditing('new'));
  const [showArchived, setShowArchived] = useState(false);
  const mealCounts = useQuery((db) => vouchers.voucherCounts(db));
  const inScope = accounts;
  const live = inScope.filter((a) => !a.archived);
  const archived = inScope.filter((a) => a.archived);
  const eur = (l: repo.AccountWithBalance[]) => l.filter((a) => a.currency === 'EUR').reduce((t, a) => t + a.balance_cents, 0);
  const total = eur(live);
  const groups = GROUPS.map((g) => ({ ...g, list: live.filter((a) => g.kinds.includes(a.kind)) })).filter((g) => g.list.length);
  // barra del totale: una fetta per conto, con il colore scelto per quel conto
  const bar = live.filter((a) => a.currency === 'EUR' && a.balance_cents > 0).sort((a, b) => b.balance_cents - a.balance_cents);
  const barSum = bar.reduce((t, a) => t + a.balance_cents, 0) || 1;
  const row = (a: repo.AccountWithBalance) => (
    <li key={a.id}>
      <button className={`row acc-row ${a.archived ? 'archived' : ''}`} onClick={() => setEditing(a)}>
        <span className="acc-tile own" style={{ ['--acc' as string]: accountColor(a) }}><AccountKindIcon kind={a.kind} size={18} /></span>
        <div>
          <div className="row-title">{a.name}</div>
          {a.note && <div className="row-sub acc-note">{a.note}</div>}
        </div>
        <span className="acc-amount" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
          <Money cents={a.balance_cents} currency={a.currency} />
          {mealCounts.has(a.id) && <span className="row-sub">{vouchers.buoni(mealCounts.get(a.id)!)}</span>}
        </span>
      </button>
    </li>
  );
  return (
    <section className="page">
      <div className="page-head">
        <h1>Conti</h1>
        <AddButton label="Nuovo conto" text="Nuovo conto" onClick={() => setEditing('new')} />
      </div>
      {!accounts.length && <Empty>Aggiungi il primo conto: conto corrente, carta, Revolut, PayPal, contanti…</Empty>}
      {live.length > 0 && (
        <div className="card acc-hero">
          <span className="kpi-label">Totale sui conti</span>
          <div className="acc-hero-value"><Money cents={total} big /></div>
          {live.length > 1 && (
            <>
              <div className="nw-bar" aria-hidden="true">
                {bar.map((a) => <span key={a.id} style={{ width: `${(a.balance_cents / barSum) * 100}%`, background: accountColor(a) }} />)}
              </div>
              <div className="nw-bar-legend">
                {bar.map((a) => <span key={a.id}><i style={{ background: accountColor(a) }} />{a.name}</span>)}
              </div>
            </>
          )}
        </div>
      )}
      {groups.map((g) => (
        <div key={g.key} className="acc-section">
          <div className="acc-group"><span>{g.label}</span><Money cents={eur(g.list)} /></div>
          <ul className="list card">{g.list.map(row)}</ul>
        </div>
      ))}
      {archived.length > 0 && (
        <div className="acc-section">
          <button type="button" className="link acc-archived-toggle" onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? 'Nascondi archiviati' : `Archiviati (${archived.length})`}
          </button>
          {showArchived && <ul className="list card">{archived.map(row)}</ul>}
        </div>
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
  const scope: Scope = account?.scope ?? 'casa'; // ambito dei conti già salvati: resta com'è
  const [color, setColor] = useState(account?.color ?? '');
  const [note, setNote] = useState(account?.note ?? '');
  // null = segue il tipo (conto deposito escluso); diventa una scelta quando si tocca la casella
  const [liquid, setLiquid] = useState<boolean | null>(account?.liquid == null ? null : account.liquid === 1);
  const liquidShown = liquid ?? liquidByDefault(kind);
  const [error, setError] = useState<string | null>(null);
  // nuovo conto di tipo buoni: buoni pasto scritti come quanti × valore, oppure welfare in €
  const [vMode, setVMode] = useState<VoucherMode | 'euro'>('pasto');
  const [vUnit, setVUnit] = useState('');
  const [vCount, setVCount] = useState('');
  const newMeal = !account && kind === 'buoni' && vMode === 'pasto';
  // conto di buoni pasto già esistente: il saldo lo danno i buoni, non si scrive a mano né si allinea alla banca
  const mealAccount = account?.voucher === 'pasto';

  function save() {
    if (!name.trim()) return setError('Dai un nome al conto.');
    let cents = opening.trim() ? inputToCents(opening) : 0; // vuoto = zero
    if (cents == null) return setError('Saldo iniziale non valido (es. 1250,00 oppure -30,00).');
    const unitCents = inputToCents(vUnit) ?? 0;
    const count = vCount.trim() ? Number(vCount.trim()) : 0;
    if (newMeal) {
      if (!(unitCents > 0)) return setError('Scrivi quanto vale un buono (es. 8,00).');
      if (!Number.isInteger(count) || count < 0) return setError('I buoni si contano interi: scrivi 0, 1, 2…');
      cents = unitCents * count;
    }
    const data = { name, kind, institution: institution || null, currency, opening_balance_cents: cents, opening_date: openingDate || null, scope, color: color || null, note, liquid: LIQUID_KINDS.has(kind) ? liquid : null };
    if (account) {
      repo.updateAccount(db, account.id, { ...data, archived });
      if (account.voucher && kind !== 'buoni' && !canBeVouchers({ kind, name })) vouchers.clearVoucherAccount(db, account.id);
    } else {
      const id = repo.createAccount(db, data);
      if (kind === 'buoni' && vMode !== 'euro') vouchers.setOpeningVouchers(db, id, vMode, newMeal ? unitCents : null, newMeal ? count : 0);
    }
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
      {!account && kind === 'buoni' && (
        <Field label="Come lo conti" group>
          <Segmented label="Come lo conti" value={vMode} onChange={setVMode} options={[{ value: 'pasto', label: 'Buoni pasto' }, { value: 'welfare', label: 'Welfare' }, { value: 'euro', label: 'Solo in euro' }]} />
        </Field>
      )}
      {newMeal && (
        <div className="grid2">
          <Field label="Valore di un buono" hint="Si può cambiare dopo: i buoni che hai già tengono il loro valore.">
            <input inputMode="decimal" value={vUnit} onChange={(e) => setVUnit(e.target.value)} placeholder="es. 8,00" />
          </Field>
          <Field label="Quanti buoni hai oggi">
            <input inputMode="numeric" value={vCount} onChange={(e) => setVCount(e.target.value)} placeholder="0" />
          </Field>
        </div>
      )}
      <div className="grid2">
        {!newMeal && (
        <Field label="Saldo iniziale" hint={mealAccount ? 'Per i buoni pasto il saldo è buoni × valore: per correggerlo usa «Ricontali» qui sotto.' : 'Il saldo prima del primo movimento che importerai.'}>
          <input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} disabled={mealAccount} />
        </Field>
        )}
        <Field label="Alla data">
          <input type="date" value={openingDate} onChange={(e) => setOpeningDate(e.target.value)} />
        </Field>
      </div>
      {account && canBeVouchers(account) && <VoucherPanel account={account} onDone={onClose} />}
      {account && !isValued(account.kind) && !mealAccount && <OlderMovements account={account} onDone={onClose} />}
      {account && !isValued(account.kind) && !mealAccount && <RealBalance account={account} onDone={onClose} />}
      <Field label="Valuta" group>
        <Segmented label="Valuta" value={currency} onChange={setCurrency} options={['EUR', 'USD', 'GBP', 'CHF'].map((c) => ({ value: c, label: c }))} />
      </Field>
      {LIQUID_KINDS.has(kind) && (
        <Field label="Liquidità" hint="Tolto dalla liquidità, il saldo resta nel patrimonio come conto deposito: utile per i risparmi messi da parte (es. Scalable, conto deposito).">
          <label className="check">
            <input type="checkbox" checked={liquidShown} onChange={(e) => setLiquid(e.target.checked)} /> Conta nella liquidità
          </label>
        </Field>
      )}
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
 * Conto con movimenti più vecchi del saldo scritto (importati prima della correzione 1.4.2):
 * il saldo li conta due volte. Un tasto li lascia nello storico e rimette il saldo scritto.
 */
function OlderMovements({ account, onDone }: { account: repo.AccountWithBalance; onDone: () => void }) {
  const { db, toast } = useApp();
  const o = useQuery((d) => repo.openingAnchor(d, account.id), [account.id]);
  if (!o || !o.older) return null;
  function apply() {
    const r = repo.fixOpeningAnchor(db, account.id);
    toast(r?.adjusted_cents ? `Saldo corretto di ${centsToInput(r.adjusted_cents)} €: i movimenti vecchi restano nello storico.` : 'Il saldo era già giusto.');
    onDone();
  }
  return (
    <div className="card soft">
      <p className="small">
        Questo conto ha {o.older === 1 ? '1 movimento' : `${o.older} movimenti`} più vecchi del saldo che hai scritto ({formatDate(account.opening_date!)}). Se quel saldo era già quello vero, ora vengono contati due volte.
        Al {formatDate(o.date)} il saldo dovrebbe essere <Money cents={o.balance_cents} />.
      </p>
      <button className="btn" onClick={apply}>Tienili solo nello storico</button>
    </div>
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
    const newer = repo.newerFixedBalance(db, account.id, date);
    if (newer) return setError(`C’è già un saldo fissato al ${formatDate(newer)}: vale quello. Per correggerlo scrivi il saldo di quel giorno o di un giorno più recente.`);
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
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn" onClick={apply}>Allinea il saldo</button>
    </details>
  );
}
