// Altro › Report del periodo: entrate, spese e totale del periodo scelto, da salvare in PDF o in Excel.
import { useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { useApp, useQuery } from './common';
import { openOrDownload } from './session';
import * as st from '../domain/stats';
import { PERIODS, PERIOD_LABEL, isPeriod, type Period } from '../domain/periods';
import { reportRange, reportSheets, reportTitle } from '../domain/periodReport';
import { sheetsToXlsx } from '../domain/exportData';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import { useSelectedAccounts } from './Selection';
import { Back } from './More';

const PKEY = 'quadra-report-period';

export function PeriodReport({ back }: { back: () => void }) {
  const { db, toast } = useApp();
  const today = todayIso();
  const sel = useSelectedAccounts();
  const [period, setPeriod] = useState<Period>(() => {
    try { const v = localStorage.getItem(PKEY); return isPeriod(v) ? v : '1M'; } catch { return '1M'; }
  });
  const [busy, setBusy] = useState<'pdf' | 'xlsx' | null>(null);
  const r = reportRange(period, today, sel);
  const tot = useQuery((d) => st.totals(d, r), [r.from, r.to, sel?.join()]);
  const net = tot.income_cents - tot.expense_cents;
  const file = `quadra-report-${period}-${today}`;

  async function run(f: 'pdf' | 'xlsx') {
    setBusy(f);
    try {
      const sheets = reportSheets(db, period, today, sel);
      if (f === 'xlsx') {
        openOrDownload(sheetsToXlsx(sheets), `${file}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Apri con Excel');
      } else {
        const { sheetsToPdf } = await import('../domain/exportPdf');
        let profile: string | undefined;
        try { profile = (JSON.parse(db.getMeta('profile') ?? 'null') as { name?: string } | null)?.name; } catch { profile = undefined; }
        const pdf = await sheetsToPdf(sheets, { title: reportTitle(period), period: `${formatDate(r.from)} – ${formatDate(r.to)}${sel ? ' · conti scelti' : ''}`, profile, today });
        openOrDownload(pdf, `${file}.pdf`, 'application/pdf', 'Apri il PDF');
      }
    } catch (e) {
      toast(`Non è andata: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="page">
      <Back onClick={back} title="Report del periodo" />
      <div className="card">
        <div className="period-bar" role="radiogroup" aria-label="Periodo">
          {PERIODS.map((p) => (
            <button key={p.value} role="radio" aria-checked={period === p.value} className={period === p.value ? 'on' : ''} onClick={() => { setPeriod(p.value); try { localStorage.setItem(PKEY, p.value); } catch { /* comodità */ } }}>{p.label}</button>
          ))}
        </div>
        <p className="muted small">{PERIOD_LABEL[period]}: {formatDate(r.from)} – {formatDate(r.to)}{sel ? ' · solo i conti scelti nel cruscotto' : ' · tutti i conti'}</p>
        <ul className="list">
          <li className="row"><span>Entrate</span><b>{formatCents(tot.income_cents)}</b></li>
          <li className="row"><span>Spese</span><b>{formatCents(tot.expense_cents)}</b></li>
          <li className="row"><span>Totale</span><b className={net < 0 ? 'neg' : 'pos'}>{net < 0 ? '−' : '+'}{formatCents(Math.abs(net))}</b></li>
        </ul>
        <p className="small">Dentro: riepilogo con il confronto col periodo prima, spese ed entrate per categoria, mese per mese, dove spendi di più, le spese più grandi e tutti i movimenti del periodo.</p>
        <div className="stack">
          <button className="btn primary wide" disabled={busy != null} onClick={() => run('pdf')}><FileText size={18} strokeWidth={1.7} aria-hidden="true" /> {busy === 'pdf' ? 'Preparo il PDF…' : 'Salva in PDF'}</button>
          <button className="btn wide" disabled={busy != null} onClick={() => run('xlsx')}><FileSpreadsheet size={18} strokeWidth={1.7} aria-hidden="true" /> {busy === 'xlsx' ? 'Preparo il file…' : 'Salva in Excel'}</button>
        </div>
      </div>
    </section>
  );
}
