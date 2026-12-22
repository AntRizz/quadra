import { Ic } from './icons';
import { Handshake, Paperclip } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Money, useQuery } from './common';
import { calendarMonth } from '../domain/calendar';
import * as repo from '../domain/repo';
import { addMonths, formatDate, todayIso } from '../domain/dates';
import { GROUP } from '../domain/money';
import { amountsHidden, formatCents } from './privacy';
import type { AgendaItem } from '../domain/planRepo';
import { PlannedItemSheet, accountLabel, useAccountNames } from './PlannedItem';

const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const GG = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];

/** Importo corto per la cella del calendario: 1.234 → "1,2k", 45,90 → "46". */
function cellEuro(cents: number): string {
  if (amountsHidden()) return '•••';
  const v = cents / 100;
  if (v >= 1000) return `${(v / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 })}k`;
  return Math.round(v).toLocaleString('it-IT', GROUP);
}

// Giorno toccato nel calendario: il + (anche quello in basso) propone quella data per il nuovo movimento.
let pickedDay: string | null = null;
/** Giorno scelto nel calendario aperto, se ce n'è uno. */
export function calendarDay(): string | null {
  return pickedDay;
}

export function CalendarView({ accountId, onOpen, onNew }: { accountId: number[] | null; onOpen: (t: repo.TxRow) => void; onNew?: () => void }) {
  const today = todayIso();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState<string>(today);
  useEffect(() => {
    pickedDay = day;
    return () => { pickedDay = null; };
  }, [day]);
  const cal = useQuery((db) => calendarMonth(db, month, today, accountId), [month, today, accountId]);
  const txs = useQuery((db) => repo.listTransactions(db, { month, accountIds: accountId ?? undefined, limit: 2000 }).filter((t) => t.date === day), [month, day, accountId]);
  const sel = cal.days.find((d) => d.date === day);
  const account = useQuery((db) => (accountId?.length === 1 ? repo.listAccounts(db).find((a) => a.id === accountId[0])?.name ?? null : null), [accountId?.join()]);
  const max = Math.max(1, ...cal.days.map((d) => d.expense_cents));
  const [openPlan, setOpenPlan] = useState<AgendaItem | null>(null);
  const names = useAccountNames();
  function shift(k: number) {
    const m = addMonths(`${month}-01`, k).slice(0, 7);
    setMonth(m);
    setDay(m === today.slice(0, 7) ? today : `${m}-01`);
  }
  return (
    <>
      <div className="card cal">
        <div className="cal-head">
          <button className="btn small" onClick={() => shift(-1)} aria-label="Mese prima">‹</button>
          <h2>{MESI[Number(month.slice(5, 7)) - 1]} {month.slice(0, 4)}</h2>
          <button className="btn small" onClick={() => shift(1)} aria-label="Mese dopo">›</button>
        </div>
        <div className="cal-sum">
          <span>Entrate <strong className="pos">{formatCents(cal.income_cents)}</strong></span>
          <span>Uscite <strong className="neg">{formatCents(cal.expense_cents)}</strong></span>
          {cal.planned_in_cents > 0 && <span>Da incassare <strong className="pos">{formatCents(cal.planned_in_cents)}</strong></span>}
          {cal.planned_out_cents > 0 && <span>Da pagare <strong className="neg">{formatCents(cal.planned_out_cents)}</strong></span>}
        </div>
        <div className="cal-grid" role="grid" aria-label="Calendario dei movimenti">
          {GG.map((g, i) => <div key={i} className="cal-dow" aria-hidden="true">{g}</div>)}
          {Array.from({ length: cal.offset }, (_, i) => <div key={`e${i}`} />)}
          {cal.days.map((d) => {
            const n = Number(d.date.slice(8, 10));
            const heat = d.expense_cents ? 0.12 + 0.5 * (d.expense_cents / max) : 0;
            const label = `${n} ${MESI[Number(month.slice(5, 7)) - 1]}: ${d.expense_cents ? `uscite ${formatCents(d.expense_cents)}` : 'nessuna uscita'}${d.income_cents ? `, entrate ${formatCents(d.income_cents)}` : ''}${d.planned.length ? `, ${d.planned.length} in scadenza` : ''}`;
            return (
              <button
                key={d.date}
                role="gridcell"
                aria-selected={d.date === day}
                aria-label={label}
                className={`cal-day ${d.date === day ? 'on' : ''} ${d.date === today ? 'today' : ''} ${d.date > today ? 'future' : ''}`}
                // secondo tocco sullo stesso giorno: nuovo movimento in quel giorno (sul conto acceso in alto)
                onClick={() => { if (d.date === day && onNew) { pickedDay = d.date; onNew(); } else setDay(d.date); }}
              >
                <span className="cal-heat" style={{ opacity: heat }} aria-hidden="true" />
                <span className="cal-n">{n}</span>
                <span className="cal-amt">{d.expense_cents ? cellEuro(d.expense_cents) : ''}</span>
                <span className="cal-marks" aria-hidden="true">
                  {d.income_cents > 0 && <i className="m-in" />}
                  {d.planned.length > 0 && <i className="m-plan" />}
                </span>
              </button>
            );
          })}
        </div>
        <div className="legend cal-legend">
          <span><i className="cal-key heat" /> più spesa</span>
          <span><i className="cal-key m-in" /> entrata</span>
          <span><i className="cal-key m-plan" /> scadenza o rata</span>
        </div>
      </div>

      <div className="card">
        <h2>{formatDate(day)}</h2>
        {sel && sel.planned.length > 0 && (
          <ul className="list">
            {sel.planned.map((p) => (
              <li key={p.key}>
                <button className="row" onClick={() => setOpenPlan(p)} aria-label={`${p.title}: apri per modificare`}>
                  <div>
                    <div className="row-title">{p.title}</div>
                    <div className="row-sub">{p.source === 'rata' ? 'rata in arrivo' : p.date < today ? `scaduta il ${formatDate(p.date)}` : 'scadenza in arrivo'}</div>
                    {p.amount_cents != null && <div className={`row-sub plan-acc ${p.account_id == null ? 'todo' : ''}`}>{accountLabel(p, names)}</div>}
                  </div>
                  {p.amount_cents != null ? <Money cents={p.amount_cents} signed calm={p.date >= today} /> : <span className="muted small">promemoria</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {txs.length ? (
          <ul className="list">
            {txs.map((t) => (
              <li key={t.id}>
                <button className="row tx" onClick={() => onOpen(t)}>
                  <div className="tx-main">
                    <div className="row-title">{t.att_count ? <><Ic i={Paperclip} label="con scontrino" /> </> : ''}{t.description || '(senza descrizione)'}</div>
                    <div className="row-sub">{t.account_name}{t.is_transfer && t.plan_ref?.startsWith('p:') ? ` · ${t.split_of != null ? t.notes || 'quota condivisa' : 'prestito o credito'}` : t.is_transfer ? ' · giroconto' : t.category_label ? ` · ${t.category_label}` : ''}{t.shared_count ? <> · <Ic i={Handshake} /> condivisa con {t.shared_count}</> : null}</div>
                  </div>
                  <Money cents={t.amount_cents} signed calm />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          !sel?.planned.length && <p className="muted small">Nessun movimento in questo giorno.</p>
        )}
        {onNew && (
          <button className="btn wide cal-add" onClick={() => { pickedDay = day; onNew(); }}>
            + Movimento il {formatDate(day)}{account ? ` su ${account}` : ''}
          </button>
        )}
      </div>
      {openPlan && <PlannedItemSheet item={openPlan} onClose={() => setOpenPlan(null)} />}
    </>
  );
}
