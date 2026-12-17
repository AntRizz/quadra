// Altro › Report: l'unico posto da cui escono PDF ed Excel. Il PDF apre con la panoramica
// (cifre, torte, conti) e continua con le tabelle.
import { useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { Empty, useApp, useQuery } from './common';
import { openOrDownload } from './session';
import * as st from '../domain/stats';
import { PERIODS, isPeriod } from '../domain/periods';
import { fullReportSheets, reportRange, reportTitle, type ReportPeriod } from '../domain/periodReport';
import { overview } from '../domain/overview';
import { sheetsToXlsx } from '../domain/exportData';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from './privacy';
import { useSelectedAccounts } from './Selection';
import { Back } from './More';

const PKEY = 'quadra-report-period';
const CHOICES: { value: ReportPeriod; label: string }[] = [...PERIODS, { value: 'TUTTO', label: 'Tutto' }];

export function PeriodReport({ back }: { back: () => void }) {
  const { db, toast } = useApp();
  const today = todayIso();
  const sel = useSelectedAccounts();
  const [period, setPeriod] = useState<ReportPeriod>(() => {
    try { const v = localStorage.getItem(PKEY); return v === 'TUTTO' || isPeriod(v) ? v : '1M'; } catch { return '1M'; }
  });
  const [busy, setBusy] = useState<'pdf' | 'xlsx' | null>(null);
  const r = useQuery((d) => reportRange(period, today, sel, d), [period, today, sel?.join()]);
  const tot = useQuery((d) => st.totals(d, r), [r.from, r.to, sel?.join()]);
  const net = tot.income_cents - tot.expense_cents;
  const file = `quadra-report-${period.toLowerCase()}-${today}`;

  async function run(f: 'pdf' | 'xlsx') {
    setBusy(f);
    try {
      const sheets = fullReportSheets(db, period, today, sel);
      if (f === 'xlsx') {
        openOrDownload(sheetsToXlsx(sheets), `${file}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Apri con Excel');
      } else {
        const { sheetsToPdf } = await import('../domain/exportPdf');
        let profile: string | undefined;
        try { profile = (JSON.parse(db.getMeta('profile') ?? 'null') as { name?: string } | null)?.name; } catch { profile = undefined; }
        const pdf = await sheetsToPdf(sheets, { title: reportTitle(period), period: `${formatDate(r.from)} – ${formatDate(r.to)}${sel ? ' · conti scelti' : ''}`, profile, today, overview: overview(db, period, today, sel) });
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
      <Back onClick={back} title="Report" />
      <div className="card">
        <div className="period-bar" role="radiogroup" aria-label="Periodo">
          {CHOICES.map((p) => (
            <button key={p.value} role="radio" aria-checked={period === p.value} className={period === p.value ? 'on' : ''} onClick={() => { setPeriod(p.value); try { localStorage.setItem(PKEY, p.value); } catch { /* comodità */ } }}>{p.label}</button>
          ))}
        </div>
        <p className="muted small">{formatDate(r.from)} – {formatDate(r.to)}{sel ? ' · solo i conti scelti nel cruscotto' : ' · tutti i conti'}</p>
        {tot.count ? (
          <ul className="list">
            <li className="row"><span>Entrate</span><b>{formatCents(tot.income_cents)}</b></li>
            <li className="row"><span>Spese</span><b>{formatCents(tot.expense_cents)}</b></li>
            <li className="row"><span>Totale</span><b className={net < 0 ? 'neg' : 'pos'}>{net < 0 ? '−' : '+'}{formatCents(Math.abs(net))}</b></li>
          </ul>
        ) : (
          <Empty>Nessun movimento in questo periodo.</Empty>
        )}
        <div className="stack">
          <button className="btn primary wide" disabled={busy != null} onClick={() => run('pdf')}><FileText size={18} strokeWidth={1.7} aria-hidden="true" /> {busy === 'pdf' ? 'Preparo il PDF…' : 'Salva in PDF'}</button>
          <button className="btn wide" disabled={busy != null} onClick={() => run('xlsx')}><FileSpreadsheet size={18} strokeWidth={1.7} aria-hidden="true" /> {busy === 'xlsx' ? 'Preparo il file…' : 'Salva in Excel'}</button>
        </div>
      </div>
    </section>
  );
}
