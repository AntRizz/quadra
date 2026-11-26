import { useState } from 'react';
import { AccountSelect, CategorySelect, Empty, Field, Money, Picker, Segmented, Sheet, type PickOption, centsToInput, inputToCents, useApp, useQuery } from './common';
import * as repo from '../domain/repo';
import { setCategoryShare, shouldAskShare } from '../domain/ambiti';
import * as people from '../domain/peopleRepo';
import { LinkRepayment, PersonEditor } from './People';
import { merchantKey } from '../domain/rules';
import { formatDate, todayIso } from '../domain/dates';
import { lastMonths } from '../domain/reports';
import { formatMonth } from '../domain/dates';
import { CalendarView } from './Calendar';
import * as work from '../domain/work';
import { businessProfile } from '../domain/business';
import { Receipts, PendingReceipts, saveReceipt } from './Receipts';

const VKEY = 'quadra-tx-view';

export function Transactions({ initialUncategorized }: { initialUncategorized?: boolean }) {
  const [accountId, setAccountId] = useState<number | null>(null);
  const [month, setMonth] = useState<string>('');
  const [cat, setCat] = useState<number | 'nessuna' | null>(initialUncategorized ? 'nessuna' : null);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(100);
  const [review, setReview] = useState(false);
  const { db } = useApp();
  const toReview = useQuery((d) => repo.reviewCount(d));
  const [editing, setEditing] = useState<repo.TxRow | 'new' | null>(null);
  const [view, setViewState] = useState<'lista' | 'calendario'>(() => {
    try { return localStorage.getItem(VKEY) === 'calendario' && !initialUncategorized ? 'calendario' : 'lista'; } catch { return 'lista'; }
  });
  const setView = (v: 'lista' | 'calendario') => {
    setViewState(v);
    try { localStorage.setItem(VKEY, v); } catch { /* comodità */ }
  };
  const rows = useQuery(
    (db) => repo.listTransactions(db, { accountId: accountId ?? undefined, month: month || undefined, categoryId: cat ?? undefined, search, limit, review: review && toReview > 0 }),
    [accountId, month, cat, search, limit, review, toReview],
  );
  const hasAccounts = useQuery((db) => repo.listAccounts(db).length > 0);
  const months = lastMonths(24).reverse();

  const groups: { date: string; items: repo.TxRow[] }[] = [];
  for (const r of rows) {
    const g = groups.at(-1);
    if (g && g.date === r.date) g.items.push(r);
    else groups.push({ date: r.date, items: [r] });
  }

  return (
    <section className="page">
      <div className="page-head">
        <h1>Movimenti</h1>
        {hasAccounts && <button className="btn primary" onClick={() => setEditing('new')}>+ Nuovo</button>}
      </div>
      <div className="view-switch">
        <Segmented label="Vista" value={view} onChange={setView} options={[{ value: 'lista', label: '☰ Lista' }, { value: 'calendario', label: '▦ Calendario' }]} />
      </div>
      {view === 'calendario' ? (
        <>
          <div className="filters"><AccountSelect value={accountId} onChange={setAccountId} allowAll /></div>
          <CalendarView accountId={accountId} onOpen={setEditing} />
        </>
      ) : (<>
      <div className="filters">
        <input type="search" placeholder="Cerca nella descrizione" value={search} onChange={(e) => setSearch(e.target.value)} />
        <AccountSelect value={accountId} onChange={setAccountId} allowAll />
        <Picker value={month} onChange={setMonth} title="Mese" options={[{ value: '', label: 'Tutti i mesi' }, ...months.map((m) => ({ value: m, label: formatMonth(m), group: m.slice(0, 4) }))]} chips />
        <CategoryFilter value={cat} onChange={setCat} />
      </div>

      {toReview > 0 && (
        review ? (
          <div className="notice small review-bar">
            <span>🔎 <b>{toReview}</b> da rivedere: tocca per correggere, ✓ se va bene.</span>
            <span className="head-actions">
              <button className="btn small" onClick={() => repo.confirmReview(db, rows.filter((r) => r.review === 'proposta').map((r) => r.id))}>✓ Conferma i proposti</button>
              <button className="btn small" onClick={() => setReview(false)}>Chiudi</button>
            </span>
          </div>
        ) : (
          <button className="banner soft" onClick={() => setReview(true)}>🔎 {toReview} movimenti importati da rivedere →</button>
        )
      )}
      {cat === 'nessuna' && <GroupCategorizer accountId={accountId} />}

      {!rows.length && <Empty>{hasAccounts ? 'Nessun movimento con questi filtri.' : 'Aggiungi un conto e importa i movimenti.'}</Empty>}

      {groups.map((g) => (
        <div key={g.date} className="day">
          <div className="day-head">{formatDate(g.date)}</div>
          <ul className="list">
            {g.items.map((t) => (
              <li key={t.id} className={t.review ? 'review-row' : undefined}>
                <button className="row tx" onClick={() => setEditing(t)}>
                  <div className="tx-main">
                    <div className="row-title">{t.att_count ? <span aria-label="con scontrino">📎 </span> : null}{t.description || '(senza descrizione)'}</div>
                    <div className="row-sub">
                      {t.account_name} ·{' '}
                      {t.is_transfer ? (
                        <span className="chip transfer">Giroconto{t.peer_account_name ? (t.amount_cents < 0 ? ` → ${t.peer_account_name}` : ` ← ${t.peer_account_name}`) : ''}</span>
                      ) : t.category_label ? (
                        <span className={`chip ${t.category_source === 'storico' || t.category_source === 'dizionario' ? 'guess' : ''}`} title={t.category_source === 'storico' ? 'Proposta da movimenti simili' : t.category_source === 'dizionario' ? 'Proposta automatica: tocca per confermare' : undefined}>
                          {t.category_label}
                        </span>
                      ) : null}
                      {!t.is_transfer && t.category_label && t.cat_scope && t.acc_scope && t.cat_scope !== t.acc_scope ? (
                        <span className="cross-tag">{t.cat_scope === 'impresa' ? 'dell’impresa, pagato da casa' : 'di casa, pagato dall’impresa'}</span>
                      ) : null}
                      {t.is_transfer || t.category_label ? null : <span className="chip todo">Da categorizzare</span>}
                      {t.review ? <span className="chip todo">{repo.REVIEW_LABEL[t.review as repo.ReviewReason]}</span> : null}
                    </div>
                  </div>
                  <Money cents={t.amount_cents} signed />
                </button>
                {t.review && (
                  <span className="review-actions">
                    {t.review === 'doppione' && <button className="btn small danger" onClick={() => repo.deleteTransaction(db, t.id)} aria-label="Elimina il doppione">Elimina</button>}
                    <button className="btn small" onClick={() => repo.confirmReview(db, [t.id])} aria-label="Va bene">✓</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {rows.length === limit && (
        <button className="btn wide" onClick={() => setLimit(limit + 200)}>Mostra altri</button>
      )}
      </>)}
      {editing && <TxEditor tx={editing === 'new' ? null : editing} defaultAccount={accountId} onClose={() => setEditing(null)} />}
    </section>
  );
}

function CategoryFilter({ value, onChange }: { value: number | 'nessuna' | null; onChange: (v: number | 'nessuna' | null) => void }) {
  const cats = useQuery((db) => repo.listCategories(db));
  const options: PickOption<number | 'nessuna' | null>[] = [
    { value: null, label: 'Tutte le categorie' },
    { value: 'nessuna', label: 'Da categorizzare' },
  ];
  for (const g of cats.filter((c) => c.parent_id == null)) {
    options.push({ value: g.id, label: `${g.name} (tutto)`, short: 'Tutto', group: g.name });
    for (const c of cats.filter((x) => x.parent_id === g.id)) options.push({ value: c.id, label: `${g.name} › ${c.name}`, short: c.name, group: g.name });
  }
  return <Picker value={value} onChange={onChange} title="Categoria" options={options} searchable chips />;
}

export function TxEditor({ tx, defaultAccount, onClose }: { tx: repo.TxRow | null; defaultAccount: number | null; onClose: () => void }) {
  const { db, toast } = useApp();
  const firstAccount = useQuery((d) => repo.listAccounts(d)[0]?.id ?? null);
  const [accountId, setAccountId] = useState<number | null>(tx?.account_id ?? defaultAccount ?? firstAccount);
  const [date, setDate] = useState(tx?.date ?? todayIso());
  const [amount, setAmount] = useState(tx ? centsToInput(Math.abs(tx.amount_cents)) : '');
  const [isExpense, setIsExpense] = useState(tx ? tx.amount_cents < 0 : true);
  const [description, setDescription] = useState(tx?.description ?? '');
  const [category, setCategory] = useState<number | null>(tx?.category_id ?? null);
  const [notes, setNotes] = useState(tx?.notes ?? '');
  const [makeRule, setMakeRule] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [personSheet, setPersonSheet] = useState<'nuovo' | 'restituzione' | null>(null);
  const [pending, setPending] = useState<Uint8Array[]>([]);
  const [askShare, setAskShare] = useState<{ id: number; name: string } | null>(null);
  const jobs = useQuery((d) => (businessProfile(d) ? work.listJobs(d) : []));
  const [jobId, setJobId] = useState<number | null>(tx?.job_id ?? null);
  const link = useQuery((d) => (tx ? people.loanOfTransaction(d, d.get<{ plan_ref: string | null }>('SELECT plan_ref FROM transactions WHERE id = ?', [tx.id])?.plan_ref) : null), [tx?.id]);

  function save() {
    let cents = inputToCents(amount.replace(/^-/, ''));
    if (cents == null || cents === 0) return setError('Importo non valido (es. 12,50).');
    if (!accountId) return setError('Scegli un conto.');
    cents = isExpense ? -Math.abs(cents) : Math.abs(cents);
    const id = tx
      ? (repo.updateTransaction(db, tx.id, { date, amount_cents: cents, description, category_id: category, notes }), tx.id)
      : repo.addTransaction(db, { account_id: accountId, date, amount_cents: cents, description, category_id: category, notes });
    for (const b of pending) saveReceipt(db, id, b);
    if (jobs.length && jobId !== (tx?.job_id ?? null)) work.setTransactionJob(db, id, jobId);
    const similar = category && !makeRule ? repo.applyToSimilar(db, id) : 0;
    if (similar) toast(`Stessa categoria proposta per altri ${similar} movimenti simili.`);
    if (makeRule && category) {
      const pattern = merchantKey(description);
      if (pattern) {
        const rid = repo.createRule(db, { match_type: 'contiene', pattern, category_id: category, direction: isExpense ? 'uscite' : 'entrate' });
        const n = repo.applyRuleToExisting(db, rid);
        toast(`Regola creata per "${pattern}". ${n ? `Applicata a ${n} movimenti già presenti.` : ''}`);
      }
    }
    const ask = shouldAskShare(db, category);
    if (ask && isExpense) return setAskShare(ask);
    onClose();
  }

  function remove() {
    if (!tx || !window.confirm('Eliminare questo movimento?')) return;
    repo.deleteTransaction(db, tx.id);
    onClose();
  }

  if (askShare) return <SharePrompt category={askShare} onClose={onClose} />;
  // il foglio del prestito sostituisce quello del movimento (niente fogli sovrapposti)
  if (tx && personSheet === 'nuovo') return <PersonEditor loan={null} fromTx={tx} onClose={onClose} />;
  if (tx && personSheet === 'restituzione') return <LinkRepayment tx={tx} onClose={onClose} />;

  return (
    <Sheet title={tx ? 'Movimento' : 'Nuovo movimento'} onClose={onClose}>
      {link ? (
        <div className="card soft">
          <p>
            {link.role === 'origine'
              ? `È il prestito ${link.loan.direction === 'dato' ? 'dato a' : 'ricevuto da'} ${link.loan.person}`
              : `È una restituzione del prestito ${link.loan.direction === 'dato' ? 'a' : 'da'} ${link.loan.person}`}
            : non conta né come entrata né come spesa.
          </p>
          <button className="btn" onClick={() => { people.unlinkTransaction(db, tx!.id); onClose(); }}>Scollega</button>
        </div>
      ) : tx?.is_transfer ? (
        <div className="card soft">
          <p>
            È un <strong>giroconto</strong>{tx.peer_account_name ? ` con ${tx.peer_account_name}` : ''}: non conta né come entrata né come spesa.
          </p>
          <button className="btn" onClick={() => { repo.unlinkTransfer(db, tx.id); onClose(); }}>Non è un giroconto</button>
        </div>
      ) : null}
      {!tx && (
        <Field label="Conto">
          <AccountSelect value={accountId} onChange={setAccountId} />
        </Field>
      )}
      <div className="seg" role="group" aria-label="Tipo">
        <button className={isExpense ? 'on' : ''} onClick={() => setIsExpense(true)}>Uscita</button>
        <button className={!isExpense ? 'on' : ''} onClick={() => setIsExpense(false)}>Entrata</button>
      </div>
      <div className="grid2">
        <Field label="Importo (€)">
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
        </Field>
        <Field label="Data">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Field label="Descrizione">
        <input value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      {!tx?.is_transfer && (
        <Field label="Categoria" hint={tx?.category_source === 'storico' || tx?.category_source === 'dizionario' ? 'Proposta automatica: salva per confermarla o cambiala.' : undefined}>
          <CategorySelect value={category} onChange={setCategory} kind={isExpense ? 'uscita' : 'entrata'} />
        </Field>
      )}
      {category && description && !tx?.is_transfer && (
        <label className="check">
          <input type="checkbox" checked={makeRule} onChange={(e) => setMakeRule(e.target.checked)} />
          Usa sempre questa categoria per &ldquo;{merchantKey(description) || description}&rdquo;
        </label>
      )}
      {jobs.length > 0 && !tx?.is_transfer && (
        <Field label="Lavoro (appezzamento o commessa)">
          <Picker value={jobId} onChange={setJobId} title="Lavoro" options={[{ value: null, label: 'Nessuno' }, ...jobs.map((j) => ({ value: j.id as number | null, label: j.name, sub: j.kind === 'appezzamento' ? j.crop ?? undefined : j.client ?? undefined }))]} />
        </Field>
      )}
      <Field label="Note">
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {tx ? <Receipts txId={tx.id} /> : <PendingReceipts items={pending} onChange={setPending} />}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {tx && <button className="btn danger" onClick={remove}>Elimina</button>}
        {tx && !tx.is_transfer && (
          <button className="btn" onClick={() => { repo.markTransfer(db, tx.id, true); onClose(); }}>È un giroconto</button>
        )}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
      {tx && !tx.is_transfer && (
        <div className="person-link">
          <span className="muted small">Soldi tra persone:</span>
          <button className="btn small" onClick={() => setPersonSheet('nuovo')}>{tx.amount_cents < 0 ? 'Ho prestato' : 'Mi hanno prestato'}</button>
          <button className="btn small" onClick={() => setPersonSheet('restituzione')}>{tx.amount_cents > 0 ? 'Mi hanno restituito' : 'Ho restituito'}</button>
        </div>
      )}
    </Sheet>
  );
}

/** Categorizza in un colpo tutti i movimenti uguali (stesso esercente e segno). */
function GroupCategorizer({ accountId }: { accountId: number | null }) {
  const { db, toast } = useApp();
  const groups = useQuery((d) => repo.uncategorizedGroups(d, accountId ?? undefined), [accountId]);
    const [all, setAll] = useState(false);
  const shown = groups.filter((g) => all || g.count > 1).slice(0, all ? 200 : 30);
  if (!groups.length) return null;
  return (
    <div className="card">
      <h2>Categorizza a gruppi</h2>
      <p className="muted small">Una scelta vale per tutti i movimenti dello stesso esercente, e i prossimi import la ricordano.</p>
      <ul className="list">
        {shown.map((g) => (
          <li key={g.key} className="row group-row">
            <div className="tx-main">
              <div className="row-title">{g.sample}</div>
              <div className="row-sub">{g.count} {g.count === 1 ? 'movimento' : 'movimenti'} · <Money cents={g.total_cents} signed /></div>
            </div>
            <div className="group-pick">
              <CategorySelect
                value={null}
                allowEmpty={false}
                kind={g.sign < 0 ? 'uscita' : 'entrata'}
                label={`Categoria per ${g.sample}`}
                extra={[{ value: -1, label: 'Giroconto tra miei conti', group: 'Movimento tra miei conti' }]}
                onChange={(v) => {
                  if (v == null) return;
                  repo.categorizeGroup(db, g.ids, v === -1 ? 'giroconto' : v);
                  toast(`${g.count} movimenti aggiornati.`);
                }}
              />
            </div>
          </li>
        ))}
      </ul>
      {!all && groups.some((g) => g.count === 1) && <button className="btn small" onClick={() => setAll(true)}>Mostra anche i movimenti singoli</button>}
    </div>
  );
}

/** Spesa promiscua: alla prima volta chiede quanta parte è dell'azienda e la ricorda per la categoria. */
function SharePrompt({ category, onClose }: { category: { id: number; name: string }; onClose: () => void }) {
  const { db, toast } = useApp();
  const [free, setFree] = useState('');
  const pick = (pct: number) => {
    setCategoryShare(db, category.id, pct);
    toast(pct ? `${category.name}: ${pct.toLocaleString('it-IT')}% all’impresa, da ora in automatico.` : `${category.name}: tutto di casa.`);
    onClose();
  };
  return (
    <Sheet title="Quanto è per l’azienda?" onClose={onClose}>
      <p><b>{category.name}</b> spesso serve sia alla casa sia all&rsquo;impresa. Che parte di queste spese è dell&rsquo;azienda?</p>
      <div className="share-opts">
        {[0, 25, 50, 100].map((p) => <button key={p} className="btn" onClick={() => pick(p)}>{p}%</button>)}
      </div>
      <Field label="Altra percentuale"><input inputMode="decimal" value={free} onChange={(e) => setFree(e.target.value)} placeholder="es. 30" /></Field>
      <div className="actions">
        <button className="btn" onClick={onClose}>Decido dopo</button>
        <button className="btn primary" disabled={!free.trim()} onClick={() => pick(Number(free.replace(',', '.')) || 0)}>Usa questa</button>
      </div>
      <p className="muted small">Vale per tutte le spese di questa categoria, anche quelle già registrate. Si cambia in Altro › Categorie.</p>
    </Sheet>
  );
}
