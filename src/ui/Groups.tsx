// "Insieme": spese condivise, collette e richieste di denaro (Piano › Insieme).
import { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Empty, Field, Help, Segmented, Sheet, centsToInput, inputToCents, useApp, useQuery } from './common';
import * as gr from '../domain/groups';
import { addDays, formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import { openOrDownload } from './session';
import { pickerAccept } from '../platform/ios';

const who = (m: string) => (m === gr.ME ? 'Tu' : m);

function myName(db: { getMeta: (k: string) => string | null }): string {
  try {
    return (JSON.parse(db.getMeta('profile') ?? 'null') as { name?: string } | null)?.name || '';
  } catch {
    return '';
  }
}

export function GroupsView() {
  const { db, toast } = useApp();
  // bonifici arrivati con la causale di una richiesta (QDR-…): si segnano da soli come pagati
  useEffect(() => {
    const txs = db.all<{ id: number; date: string; amount_cents: number; description: string }>(
      "SELECT id, date, amount_cents, description FROM transactions WHERE amount_cents > 0 AND date >= ? AND UPPER(description) LIKE '%QDR-%'",
      [addDays(todayIso(), -180)],
    );
    const n = txs.length ? gr.matchRequestPayments(db, txs) : 0;
    if (n) toast(n === 1 ? 'Un bonifico richiesto è arrivato.' : `${n} bonifici richiesti sono arrivati.`);
  }, [db, toast]);
  const groups = useQuery((d) => gr.listGroups(d));
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<gr.Group | 'spese' | 'colletta' | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const totals = useQuery((d) => gr.groupTotals(d));
  return (
    <>
      {groups.length > 0 && (
        <div className="kpis">
          <div className="kpi"><span className="kpi-label">Ti devono</span><span className="kpi-value pos">{formatCents(totals.to_receive)}</span></div>
          <div className="kpi"><span className="kpi-label">Devi</span><span className="kpi-value neg">{formatCents(totals.to_give)}</span></div>
        </div>
      )}
      <div className="actions left">
        <button className="btn primary" onClick={() => setEditing('spese')}>+ Gruppo di spese</button>
        <button className="btn" onClick={() => setEditing('colletta')}>+ Colletta</button>
        <button className="btn ghost" onClick={() => fileRef.current?.click()}>Apri un file</button>
        <input ref={fileRef} type="file" accept={pickerAccept('.quadragruppo,application/json')} hidden aria-label="File del gruppo" onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(setImporting); e.target.value = ''; }} />
        <Help text="Viaggi, casa condivisa, cene: segni chi ha pagato e come dividere, l'app dice chi deve cosa a chi. Il gruppo si manda agli altri come file: niente account e niente server." />
      </div>
      {!groups.length ? <Empty>Nessun gruppo ancora.</Empty> : (
        <ul className="list card">
          {groups.map((g) => <GroupRow key={g.id} g={g} onOpen={() => setOpen(g.id)} />)}
        </ul>
      )}
      {open && <GroupSheet id={open} onClose={() => setOpen(null)} onEdit={(g) => { setOpen(null); setEditing(g); }} />}
      {editing && <GroupEditor group={typeof editing === 'string' ? null : editing} kind={typeof editing === 'string' ? editing : editing.kind} onClose={(id) => { setEditing(null); if (id) setOpen(id); }} />}
      {importing && <ImportSheet text={importing} onClose={(id) => { setImporting(null); if (id) setOpen(id); }} />}
    </>
  );
}

function GroupRow({ g, onOpen }: { g: gr.Group; onOpen: () => void }) {
  const mine = gr.balances(g)[gr.ME] ?? 0;
  const col = g.kind === 'colletta' ? gr.collection(g) : null;
  const p = col && g.target_cents ? Math.min(1, col.collected / g.target_cents) : 0;
  return (
    <li>
      <button className="row" onClick={onOpen}>
        <div>
          <div className="row-title">{g.name}</div>
          {col ? (
            <>
              <div className="meter"><div className="meter-fill good" style={{ width: `${Math.round(p * 100)}%` }} /></div>
              <div className="row-sub">{formatCents(col.collected)} di {formatCents(g.target_cents ?? 0)}{col.missing.length ? ` · mancano ${col.missing.length}` : ' · completa'}</div>
            </>
          ) : (
            <div className="row-sub">{g.members.length + 1} persone · {g.expenses.length} spese</div>
          )}
        </div>
        {!col && <span className={`money ${mine > 0 ? 'pos' : mine < 0 ? 'neg' : 'muted'}`}>{mine > 0 ? `+${formatCents(mine)}` : mine < 0 ? formatCents(mine) : 'in pari'}</span>}
      </button>
    </li>
  );
}

function GroupSheet({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (g: gr.Group) => void }) {
  const { db, toast } = useApp();
  const g = useQuery((d) => gr.getGroup(d, id), [id]);
  const [expense, setExpense] = useState<gr.GroupExpense | 'new' | null>(null);
  const [request, setRequest] = useState<{ who: string; cents: number } | null>(null);
  const [contrib, setContrib] = useState<string | null>(null);
  if (!g) return null;
  const all = gr.everyone(g);
  const b = gr.balances(g);
  const steps = gr.settle(g);
  const col = g.kind === 'colletta' ? gr.collection(g) : null;
  const cost = gr.myCost(g);
  function exportFile() {
    const text = gr.exportGroup(g!, myName(db) || 'Io');
    openOrDownload(text, `${g!.name.replace(/[^\w\- ]+/g, '').trim() || 'gruppo'}.quadragruppo`, 'application/json', g!.name);
  }
  return (
    <Sheet title={g.name} onClose={onClose}>
      {col ? (
        <>
          <div className="meter"><div className="meter-fill good" style={{ width: `${Math.round(Math.min(1, col.collected / (g.target_cents || 1)) * 100)}%` }} /></div>
          <p className="small">Raccolti <b>{formatCents(col.collected)}</b> di {formatCents(g.target_cents ?? 0)} · {formatCents(col.per_head)} a testa</p>
          <ul className="list card">
            {all.filter((m) => m !== (g.collector ?? gr.ME)).map((m) => {
              const missing = col.missing.includes(m);
              return (
                <li key={m} className="row">
                  <div><div className="row-title">{who(m)}</div><div className={`row-sub ${missing ? '' : 'pos'}`}>{missing ? 'deve ancora versare' : 'ha versato'}</div></div>
                  {missing && (g.collector ?? gr.ME) === gr.ME && (
                    <span className="head-actions">
                      <button className="btn small" onClick={() => setRequest({ who: m, cents: col.per_head })}>Chiedi</button>
                      <button className="btn small ghost" onClick={() => setContrib(m)}>Ha versato</button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <>
          <ul className="list card">
            {all.map((m) => (
              <li key={m} className="row">
                <div className="row-title">{who(m)}</div>
                <span className={`money ${b[m] > 0 ? 'pos' : b[m] < 0 ? 'neg' : 'muted'}`}>{b[m] > 0 ? `riceve ${formatCents(b[m])}` : b[m] < 0 ? `deve ${formatCents(-b[m])}` : 'in pari'}</span>
              </li>
            ))}
          </ul>
          {steps.length > 0 && (
            <>
              <h3>Per chiudere i conti</h3>
              <ul className="list card">
                {steps.map((s) => (
                  <li key={`${s.from}-${s.to}`} className="row">
                    <div><div className="row-title">{who(s.from)} → {who(s.to)}</div><div className="row-sub">{formatCents(s.amount_cents)}</div></div>
                    <span className="head-actions">
                      {s.to === gr.ME && <button className="btn small" onClick={() => setRequest({ who: s.from, cents: s.amount_cents })}>Chiedi</button>}
                      <button className="btn small ghost" onClick={() => { gr.addPayment(db, g.id, { date: todayIso(), from: s.from, to: s.to, amount_cents: s.amount_cents }); toast('Segnato come pagato.'); }}>Pagato</button>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="page-head"><h3>Spese</h3><button className="btn small primary" onClick={() => setExpense('new')}>+ Spesa</button></div>
          {!g.expenses.length ? <Empty>Nessuna spesa ancora.</Empty> : (
            <ul className="list card">
              {[...g.expenses].reverse().map((e) => (
                <li key={e.id}>
                  <button className="row" onClick={() => setExpense(e)}>
                    <div><div className="row-title">{e.description || 'Spesa'}</div><div className="row-sub">{formatDate(e.date)} · ha pagato {e.payer === gr.ME ? 'tu' : e.payer}{e.tx_id ? ' · collegata al conto' : ''}</div></div>
                    <span className="money">{formatCents(e.amount_cents)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {g.expenses.length > 0 && <p className="small muted">Hai pagato {formatCents(cost.paid)} · la tua parte è {formatCents(cost.share)}</p>}
        </>
      )}
      <div className="actions">
        <button className="btn ghost" onClick={() => { if (window.confirm(`Eliminare "${g.name}"?`)) { gr.deleteGroup(db, g.id); onClose(); } }}>Elimina</button>
        <button className="btn" onClick={() => onEdit(g)}>Modifica</button>
        <button className="btn primary" onClick={exportFile}>Manda agli altri</button>
      </div>
      {expense && <ExpenseEditor g={g} e={expense === 'new' ? null : expense} onClose={() => setExpense(null)} />}
      {request && <RequestSheet g={g} who={request.who} cents={request.cents} onClose={() => setRequest(null)} />}
      {contrib && col && (
        <Sheet title={`Versamento di ${contrib}`} onClose={() => setContrib(null)}>
          <ContributionForm per={col.per_head} onSave={(c) => { gr.addPayment(db, g.id, { date: todayIso(), from: contrib, to: g.collector ?? gr.ME, amount_cents: c }); setContrib(null); }} />
        </Sheet>
      )}
    </Sheet>
  );
}

function ContributionForm({ per, onSave }: { per: number; onSave: (c: number) => void }) {
  const [v, setV] = useState(centsToInput(per));
  return (
    <>
      <Field label="Importo (€)"><input inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} autoFocus /></Field>
      <div className="actions"><button className="btn primary" disabled={!inputToCents(v)} onClick={() => onSave(inputToCents(v) ?? 0)}>Salva</button></div>
    </>
  );
}

function GroupEditor({ group, kind, onClose }: { group: gr.Group | null; kind: gr.Group['kind']; onClose: (id?: string) => void }) {
  const { db } = useApp();
  const [name, setName] = useState(group?.name ?? '');
  const [members, setMembers] = useState<string[]>(group?.members ?? []);
  const [newMember, setNewMember] = useState('');
  const [target, setTarget] = useState(group?.target_cents ? centsToInput(group.target_cents) : '');
  const [iban, setIban] = useState(group?.iban ?? '');
  const [holder, setHolder] = useState(group?.holder ?? myName(db));
  const [paypal, setPaypal] = useState(group?.paypal ?? '');
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    const m = newMember.trim();
    if (m && !members.includes(m) && m.toLowerCase() !== gr.ME) setMembers([...members, m]);
    setNewMember('');
  };
  function save() {
    const list = newMember.trim() ? [...members, newMember.trim()] : members;
    if (!list.length) return setError('Aggiungi almeno un’altra persona.');
    if (iban.trim() && !gr.validIban(iban)) return setError('IBAN non valido: controlla le cifre.');
    if (kind === 'colletta' && !inputToCents(target)) return setError('Scrivi quanto volete raccogliere.');
    const id = gr.saveGroup(db, { id: group?.id, name: name || (kind === 'colletta' ? 'Colletta' : 'Gruppo'), kind, members: list, target_cents: kind === 'colletta' ? inputToCents(target) : null, iban: iban.trim() ? gr.normalizeIban(iban) : null, holder: holder.trim() || null, paypal: paypal.trim() || null });
    onClose(id);
  }
  return (
    <Sheet title={group ? 'Modifica' : kind === 'colletta' ? 'Nuova colletta' : 'Nuovo gruppo'} onClose={() => onClose()}>
      <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'colletta' ? 'es. Regalo per Marta' : 'es. Vacanza in Puglia'} autoFocus={!group} /></Field>
      {kind === 'colletta' && <Field label="Da raccogliere (€)"><input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></Field>}
      <Field label="Con chi" group>
        <div className="chip-row">
          <span className="chip-opt on">Tu</span>
          {members.map((m) => <button key={m} type="button" className="chip-opt on" onClick={() => setMembers(members.filter((x) => x !== m))} aria-label={`Togli ${m}`}>{m} ×</button>)}
        </div>
        <div className="inline-add">
          <input value={newMember} onChange={(e) => setNewMember(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} placeholder="Nome" aria-label="Nome della persona" />
          <button type="button" className="btn" onClick={add}>Aggiungi</button>
        </div>
      </Field>
      <h3>Per ricevere i soldi <Help text="Facoltativo. Servono per il messaggio di richiesta e per il QR del bonifico. Restano sul tuo telefono e non entrano nel file che mandi agli altri." /></h3>
      <Field label="IBAN"><input value={iban} onChange={(e) => setIban(e.target.value.toUpperCase())} placeholder="IT…" autoCapitalize="characters" spellCheck={false} /></Field>
      <div className="grid2">
        <Field label="Intestatario"><input value={holder} onChange={(e) => setHolder(e.target.value)} /></Field>
        <Field label="PayPal.me"><input value={paypal} onChange={(e) => setPaypal(e.target.value)} placeholder="nome utente" autoCapitalize="none" /></Field>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions"><button className="btn primary" onClick={save}>Salva</button></div>
    </Sheet>
  );
}

function ExpenseEditor({ g, e, onClose }: { g: gr.Group; e: gr.GroupExpense | null; onClose: () => void }) {
  const { db } = useApp();
  const all = gr.everyone(g);
  const [description, setDescription] = useState(e?.description ?? '');
  const [amount, setAmount] = useState(e ? centsToInput(e.amount_cents) : '');
  const [date, setDate] = useState(e?.date ?? todayIso());
  const [payer, setPayer] = useState(e?.payer ?? gr.ME);
  const [mode, setMode] = useState<gr.SplitMode>(e?.mode ?? 'uguale');
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(all.map((m) => [m, e ? (e.mode === 'importi' ? centsToInput(e.shares[m] ?? 0) : String(e.shares[m] ?? '')) : ''])),
  );
  const [out, setOut] = useState<Set<string>>(() => new Set(e?.mode === 'uguale' ? all.filter((m) => e.shares[m] === 0) : []));
  const [error, setError] = useState<string | null>(null);
  const cents = inputToCents(amount) ?? 0;
  const shares = useMemo<Record<string, number>>(() => {
    if (mode === 'uguale') return Object.fromEntries(all.map((m) => [m, out.has(m) ? 0 : 1]));
    if (mode === 'importi') return Object.fromEntries(all.map((m) => [m, inputToCents(vals[m] ?? '') ?? 0]));
    return Object.fromEntries(all.map((m) => [m, Number((vals[m] ?? '').replace(',', '.')) || 0]));
  }, [mode, vals, out, all]);
  const preview = cents ? gr.shareOf({ amount_cents: cents, mode, shares }, all) : {};
  function save() {
    if (!cents) return setError('Scrivi l’importo.');
    const err = gr.splitError({ amount_cents: cents, mode, shares }, all);
    if (err) return setError(err);
    let tx = e?.tx_id ?? null;
    // cambiano importo, chi ha pagato o le parti: il collegamento al conto non torna più, lo tolgo
    if (e && tx && (cents !== e.amount_cents || payer !== e.payer || mode !== e.mode || JSON.stringify(shares) !== JSON.stringify(e.shares))) {
      gr.unlinkExpense(db, g.id, e.id);
      tx = null;
    }
    gr.addExpense(db, g.id, { id: e?.id, date, description: description.trim(), amount_cents: cents, payer, mode, shares, tx_id: tx });
    onClose();
  }
  return (
    <Sheet title={e ? 'Spesa' : 'Nuova spesa'} onClose={onClose}>
      <Field label="Cosa"><input value={description} onChange={(ev) => setDescription(ev.target.value)} placeholder="es. Cena" autoFocus={!e} /></Field>
      <div className="grid2">
        <Field label="Importo (€)"><input inputMode="decimal" value={amount} onChange={(ev) => setAmount(ev.target.value)} /></Field>
        <Field label="Data"><input type="date" value={date} onChange={(ev) => ev.target.value && setDate(ev.target.value)} /></Field>
      </div>
      <Field label="Ha pagato" group>
        <div className="chip-row">{all.map((m) => <button key={m} type="button" className={`chip-opt ${payer === m ? 'on' : ''}`} onClick={() => setPayer(m)}>{who(m)}</button>)}</div>
      </Field>
      <Field label="Come dividere" group><Segmented label="Come dividere" value={mode} onChange={setMode} options={gr.SPLIT_MODES.map((x) => ({ value: x.value, label: x.value === 'uguale' ? 'Uguale' : x.value === 'importi' ? '€' : x.value === 'percentuali' ? '%' : 'Quote' }))} /></Field>
      <ul className="list card split-list">
        {all.map((m) => (
          <li key={m} className="row">
            <div className="row-title">{who(m)}</div>
            {mode === 'uguale' ? (
              <button type="button" className={`chip-opt ${out.has(m) ? '' : 'on'}`} onClick={() => { const n = new Set(out); if (n.has(m)) n.delete(m); else n.add(m); setOut(n); }}>{out.has(m) ? 'non c’è' : 'c’è'}</button>
            ) : (
              <input className="split-input" inputMode="decimal" value={vals[m] ?? ''} onChange={(ev) => setVals({ ...vals, [m]: ev.target.value })} aria-label={`Parte di ${who(m)}`} placeholder={mode === 'importi' ? '€' : mode === 'percentuali' ? '%' : 'quote'} />
            )}
            <span className="money muted small">{preview[m] != null ? formatCents(preview[m]) : ''}</span>
          </li>
        ))}
      </ul>
      {e && payer === gr.ME && <LinkTx g={g} e={e} onDone={onClose} />}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {e && <button className="btn danger" onClick={() => { if (e.tx_id) gr.unlinkExpense(db, g.id, e.id); gr.deleteExpense(db, g.id, e.id); onClose(); }}>Elimina</button>}
        <button className="btn primary" onClick={save}>Salva</button>
      </div>
    </Sheet>
  );
}

/** Collega la spesa che ho pagato io al movimento del conto: la parte degli altri esce dalle mie spese. */
function LinkTx({ g, e, onDone }: { g: gr.Group; e: gr.GroupExpense; onDone: () => void }) {
  const { db, toast } = useApp();
  const list = useQuery((d) => (e.tx_id ? [] : gr.expenseCandidates(d, e)), [e.id, e.tx_id]);
  if (e.tx_id) {
    return (
      <div className="card pad link-tx">
        <p className="small">Collegata al movimento del conto: nelle tue spese conta solo la tua parte.</p>
        <button className="btn small" onClick={() => { gr.unlinkExpense(db, g.id, e.id); toast('Spesa scollegata.'); onDone(); }}>Scollega</button>
      </div>
    );
  }
  return (
    <div className="link-tx">
      <p className="label">Collega al movimento</p>
      {list.length === 0 ? (
        <p className="small muted">Nessun movimento di {formatCents(e.amount_cents)} vicino al {formatDate(e.date)}.</p>
      ) : (
        <ul className="list card">
          {list.map((t) => (
            <li key={t.id}>
              <button className="row" onClick={() => { gr.linkExpense(db, g.id, e.id, t.id); toast('Collegata: la parte degli altri non conta più come tua spesa.'); onDone(); }}>
                <div><div className="row-title">{t.description}</div><div className="row-sub">{formatDate(t.date)} · {t.account}</div></div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RequestSheet({ g, who: person, cents, onClose }: { g: gr.Group; who: string; cents: number; onClose: () => void }) {
  const { db, toast } = useApp();
  const text = gr.requestText(g, person, cents);
  const noted = () => gr.noteRequest(db, g.id, person, cents, todayIso());
  const ref = gr.requestRef(g.id, person);
  const qr = useMemo(() => {
    if (!g.iban || !gr.validIban(g.iban)) return null;
    const q = qrcode(0, 'M');
    q.addData(gr.epcPayload({ name: g.holder || 'Beneficiario', iban: g.iban, amount_cents: cents, text: ref }), 'Byte');
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [g, cents, ref]);
  async function share() {
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast('Messaggio copiato.'); }
      noted();
    } catch { /* annullato */ }
  }
  return (
    <Sheet title={`Chiedi a ${person}`} onClose={onClose}>
      <p className="request-amount">{formatCents(cents)}</p>
      <pre className="request-text">{text}</pre>
      {qr && (
        <>
          <div className="request-qr" aria-label="QR del bonifico" dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="small muted center">QR del bonifico (standard europeo EPC): se l&rsquo;app della banca lo legge, trova beneficiario, importo e causale già scritti.</p>
        </>
      )}
      {!g.iban && !g.paypal && <p className="small muted">Aggiungi IBAN o PayPal.me in Modifica per metterli nel messaggio.</p>}
      <div className="actions">
        <button className="btn" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { noted(); toast('Messaggio copiato.'); }); }}>Copia</button>
        <button className="btn primary" onClick={() => void share()}>Manda</button>
      </div>
    </Sheet>
  );
}

function ImportSheet({ text, onClose }: { text: string; onClose: (id?: string) => void }) {
  const { db, toast } = useApp();
  const parsed = useMemo(() => {
    try {
      const f = JSON.parse(text) as gr.GroupFile;
      return f?.quadra_gruppo === 1 ? f : null;
    } catch {
      return null;
    }
  }, [text]);
  if (!parsed) {
    return <Sheet title="File non valido" onClose={() => onClose()}><p>Questo file non è un gruppo di Quadra.</p></Sheet>;
  }
  const names = parsed.group.members.filter((m) => m !== parsed.from);
  return (
    <Sheet title={parsed.group.name} onClose={() => onClose()}>
      <p>Te l&rsquo;ha mandato <b>{parsed.from}</b>. Chi sei tu nel gruppo?</p>
      <div className="chip-row">
        {names.map((m) => (
          <button key={m} type="button" className="chip-opt" onClick={() => {
            try {
              const r = gr.importGroup(db, text, m);
              toast(r.added ? `Gruppo aggiornato: ${r.added} novità.` : 'Il gruppo era già aggiornato.');
              onClose(r.id);
            } catch (err) {
              toast(err instanceof Error ? err.message : String(err));
            }
          }}>{m}</button>
        ))}
      </div>
    </Sheet>
  );
}
