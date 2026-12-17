import { Ic } from './icons';
import { Handshake } from 'lucide-react';
// Spesa condivisa: ho pagato io anche per altri (pizza, regalo, benzina). Le quote degli altri diventano
// crediti verso ciascuno (Prestiti tra persone), si ricordano con un messaggio WhatsApp già scritto e,
// quando l'amico paga, si saldano su un conto: Quadra scrive l'entrata e chiude il credito.
import { useState } from 'react';
import { AccountSelect, Field, Sheet, centsToInput, inputToCents, useApp, useQuery } from './common';
import * as people from '../domain/peopleRepo';
import { listAccounts } from '../domain/repo';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import { openWhatsApp } from '../platform/support';
import type { Db } from '../db/database';

export interface ShareRow {
  person: string;
  amount: string; // come scritto (12,50)
}

export const emptyShare = (): ShareRow => ({ person: '', amount: '' });

/** Righe pulite per il salvataggio, oppure il messaggio d'errore. */
export function parseShares(rows: ShareRow[]): people.ShareInput[] | string {
  const out: people.ShareInput[] = [];
  for (const r of rows) {
    if (!r.person.trim() && !r.amount.trim()) continue;
    if (!r.person.trim()) return 'Manca il nome di una persona della spesa condivisa.';
    const c = inputToCents(r.amount.replace(/^-/, ''));
    if (c == null || c <= 0) return `Scrivi quanto ti deve ${r.person.trim()} (es. 15,00).`;
    out.push({ person: r.person.trim(), amount_cents: c });
  }
  return out.length ? out : 'Scrivi almeno un nome e quanto ti deve.';
}

/** Controllo prima di salvare: le quote devono lasciare qualcosa a me (o essere una sola persona per tutto). */
export function shareProblem(mine_cents: number, shares: people.ShareInput[], alreadySplit: boolean): string | null {
  const sum = shares.reduce((s, x) => s + x.amount_cents, 0);
  if (sum < mine_cents) return null;
  if (sum === mine_cents && shares.length === 1 && !alreadySplit) return null;
  return `Le quote (${formatCents(sum)}) superano ${alreadySplit ? 'quello che resta a te' : 'la spesa'} (${formatCents(mine_cents)}): lascia almeno un centesimo per te, oppure una sola persona per tutto.`;
}

/** Nomi e quote degli altri, con "Dividi in parti uguali". total_cents = spesa intera (o quanto resta a me). */
export function ShareFields({ rows, onChange, total_cents }: { rows: ShareRow[]; onChange: (r: ShareRow[]) => void; total_cents: number }) {
  const names = useQuery((d) => people.personNames(d));
  const set = (i: number, p: Partial<ShareRow>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const each = people.equalShares(total_cents, rows.length);
  return (
    <div className="share-box">
      {rows.map((r, i) => (
        <div key={i} className="share-row">
          <Field label={i === 0 ? 'Chi ti deve' : `Persona ${i + 1}`}>
            <input value={r.person} onChange={(e) => set(i, { person: e.target.value })} list="share-names" placeholder="es. Marco" autoComplete="off" />
          </Field>
          <Field label="Quanto (€)">
            <input inputMode="decimal" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} placeholder={each > 0 ? centsToInput(each) : '0,00'} />
          </Field>
          {rows.length > 1 && (
            <button type="button" className="btn small share-del" aria-label={`Togli ${r.person || `persona ${i + 1}`}`} onClick={() => onChange(rows.filter((_, k) => k !== i))}>✕</button>
          )}
        </div>
      ))}
      <datalist id="share-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      <div className="share-tools">
        <button type="button" className="btn small" onClick={() => onChange([...rows, emptyShare()])}>+ Un&rsquo;altra persona</button>
        {total_cents > 0 && (
          <button type="button" className="btn small" onClick={() => onChange(rows.map((r) => ({ ...r, amount: centsToInput(each) })))}>
            Parti uguali ({rows.length + 1} con te: {formatCents(each)} a testa)
          </button>
        )}
      </div>
      <p className="small muted">Ogni persona diventa un credito in Conti › Prestiti tra persone. La tua parte resta nella categoria della spesa.</p>
    </div>
  );
}

export function sendReminder(db: Db, l: people.PersonLoan) {
  openWhatsApp(people.creditMessage(l, people.myName(db)));
}

/** Crediti nati da un movimento: chi deve quanto, con WhatsApp, "Ha pagato" e "Togli". */
export function SharedCredits({ txId, onSettle }: { txId: number; onSettle: (loanId: number) => void }) {
  const { db, toast } = useApp();
  const credits = useQuery((d) => people.sharedCredits(d, txId), [txId]);
  if (!credits.length) return null;
  return (
    <div className="card soft shared-card">
      <p className="small"><strong><Ic i={Handshake} /> Ti devono</strong>: queste quote non contano come tua spesa.</p>
      <ul className="list">
        {credits.map(({ loan: l }) => (
          <li key={l.id} className="row shared-credit">
            <div>
              <div className="row-title">{l.person}</div>
              <div className="row-sub">{l.closed ? `saldato · ${formatCents(l.amount_cents)}` : `ti deve ${formatCents(l.residual_cents)}${l.repaid_cents ? ` di ${formatCents(l.amount_cents)}` : ''}`}</div>
            </div>
            <span className="shared-actions">
              {!l.closed && <button type="button" className="btn small" onClick={() => sendReminder(db, l)} aria-label={`Ricorda a ${l.person} su WhatsApp`}>WhatsApp</button>}
              {!l.closed && <button type="button" className="btn small primary" onClick={() => onSettle(l.id)}>Ha pagato</button>}
              <button
                type="button"
                className="btn small"
                aria-label={`Togli ${l.person} dalla spesa condivisa`}
                onClick={() => {
                  if (!window.confirm(`Togliere ${l.person} dalla spesa condivisa? La sua quota torna nella tua spesa${l.repaid_cents ? ' e il pagamento registrato da Quadra sparisce' : ''}.`)) return;
                  people.deletePersonLoan(db, l.id);
                  toast(`Tolto ${l.person}: la sua quota torna nella tua spesa.`);
                }}
              >✕</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Subito dopo aver salvato una spesa condivisa: un tasto WhatsApp per ogni persona. */
export function ShareDoneSheet({ loanIds, onClose }: { loanIds: number[]; onClose: () => void }) {
  const { db } = useApp();
  const loans = useQuery((d) => loanIds.map((id) => people.getPersonLoan(d, id)).filter((l): l is people.PersonLoan => !!l), [loanIds.join()]);
  return (
    <Sheet title="Spesa condivisa salvata" onClose={onClose}>
      <p className="small">Ho segnato {loans.length === 1 ? 'il credito' : `${loans.length} crediti`}. Vuoi mandare il promemoria su WhatsApp?</p>
      <ul className="list">
        {loans.map((l) => (
          <li key={l.id} className="row">
            <div>
              <div className="row-title">{l.person}</div>
              <div className="row-sub">ti deve {formatCents(l.residual_cents)}</div>
            </div>
            <button type="button" className="btn small primary" onClick={() => sendReminder(db, l)}>Manda su WhatsApp</button>
          </li>
        ))}
      </ul>
      <p className="small muted">Si apre WhatsApp con il messaggio già scritto: scegli tu la chat. Puoi farlo anche dopo, dal movimento o da Conti › Prestiti tra persone.</p>
      <div className="actions"><button className="btn" onClick={onClose}>Fatto</button></div>
    </Sheet>
  );
}

/** L'amico ha pagato: su che conto? Scrive l'entrata e chiude il credito (o collega un movimento già arrivato). */
export function SettleSheet({ loanId, onClose }: { loanId: number; onClose: () => void }) {
  const { db, toast } = useApp();
  const loan = useQuery((d) => people.getPersonLoan(d, loanId), [loanId]);
  const onlyAccount = useQuery((d) => { const a = listAccounts(d); return a.length === 1 ? a[0].id : null; });
  const candidates = useQuery((d) => people.settleCandidates(d, loanId), [loanId]);
  const [accountId, setAccountId] = useState<number | null>(onlyAccount);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState<string | null>(null);
  if (!loan) return null;
  const l = loan;
  const accName = (id: number) => listAccounts(db).find((a) => a.id === id)?.name ?? '';
  function save() {
    if (!accountId) return setError('Scegli su che conto sono arrivati i soldi.');
    const c = amount.trim() ? inputToCents(amount.replace(/^-/, '')) : l.residual_cents;
    if (c == null || c <= 0) return setError('Importo non valido.');
    try {
      people.settleOnAccount(db, l.id, accountId, date, c);
    } catch (e) {
      return setError((e as Error).message);
    }
    toast(c >= l.residual_cents ? `${l.person} ha saldato: +${formatCents(Math.min(c, l.residual_cents))} su ${accName(accountId)}, credito chiuso.` : `Registrati ${formatCents(c)} da ${l.person} su ${accName(accountId)}: ne mancano ${formatCents(l.residual_cents - c)}.`);
    onClose();
  }
  return (
    <Sheet title={`${l.person} ha pagato`} onClose={onClose}>
      <p className="small">Ti deve {formatCents(l.residual_cents)}{l.note ? ` per ${l.note}` : ''}. Su che conto sono arrivati?</p>
      <Field label="Conto" group>
        <AccountSelect value={accountId} onChange={setAccountId} buttons />
      </Field>
      <div className="grid2">
        <Field label="Importo (€)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={centsToInput(l.residual_cents)} /></Field>
        <Field label="Data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions"><button className="btn primary" onClick={save}>Salda {amount.trim() ? '' : 'tutto'}</button></div>
      <p className="small muted">Quadra scrive l&rsquo;entrata sul conto (non conta come guadagno: sono soldi che tornano) e chiude il credito.</p>
      {candidates.length > 0 && (
        <>
          <h3>Sono già sul conto?</h3>
          <p className="small muted">Se hai già importato il bonifico, collegalo invece di scrivere un&rsquo;altra entrata.</p>
          <div className="picker-rows">
            {candidates.map((t) => (
              <button
                key={t.id}
                className="pick-opt"
                onClick={() => {
                  people.addRepayment(db, l.id, Math.min(t.amount_cents, l.residual_cents), t.date, null, t.id);
                  toast(`Collegato: ${l.person} ${t.amount_cents >= l.residual_cents ? 'ha saldato' : `ha pagato ${formatCents(t.amount_cents)}`}.`);
                  onClose();
                }}
              >
                <span className="pick-main">{t.description || '(senza descrizione)'}</span>
                <span className="pick-sub">{formatDate(t.date)} · {t.account} · {formatCents(t.amount_cents)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}

