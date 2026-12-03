import { useEffect, useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import { printPage } from '../platform/native';
import { createPortal } from 'react-dom';
import { Segmented, Sheet, useQuery, Help } from './common';
import * as acc from '../domain/accountant';
import { todayIso } from '../domain/dates';
import { formatCents } from '../domain/money'; // stampa per il commercialista: sempre le cifre vere

/** Riepilogo per il commercialista: un PDF stampabile con totali, IVA, fatture, beni, finanziamenti, IMU e F24. */
export function AccountantSheet({ onClose }: { onClose: () => void }) {
  const thisYear = Number(todayIso().slice(0, 4));
  const [year, setYear] = useState(thisYear - (Number(todayIso().slice(5, 7)) <= 6 ? 1 : 0));
  const [show, setShow] = useState(false);
  const s = useQuery((d) => acc.packageSummary(d, year), [year]);
  if (show) return <AccountantReport year={year} onClose={() => setShow(false)} />;
  return (
    <Sheet title="Riepilogo per il commercialista" onClose={onClose}>
      <Segmented<number> label="Anno" value={year} onChange={setYear} options={[thisYear - 1, thisYear].map((y) => ({ value: y, label: String(y) }))} />
      {s && (
        <>
          {s.checks.length > 0 && (
            <div className="notice warn small"><b>Prima di mandarlo:</b><ul>{s.checks.map((c) => <li key={c}>{c}</li>)}</ul></div>
          )}
          <table className="mini-table">
            <tbody>
              <tr><td>Ricavi incassati</td><td className="num">{formatCents(s.revenue)}</td></tr>
              <tr><td>Costi pagati</td><td className="num">{formatCents(s.costs)}</td></tr>
              <tr><td>Fatture emesse / ricevute</td><td className="num">{s.invoices_out} / {s.invoices_in}</td></tr>
              <tr><td>IVA dell&rsquo;anno</td><td className="num">{formatCents(s.vat_due)}</td></tr>
              <tr><td>Ammortamenti</td><td className="num">{formatCents(s.depreciation)}</td></tr>
              <tr><td>Interessi sui finanziamenti</td><td className="num">{formatCents(s.loan_interest)}</td></tr>
              <tr><td>F24 dell&rsquo;anno</td><td className="num">{s.f24.length} · {formatCents(s.f24.reduce((t, f) => t + f.cents, 0))}</td></tr>
            </tbody>
          </table>
          <div className="help-inline"><Help>Il PDF contiene anche l&rsquo;elenco delle fatture, le liquidazioni IVA, i corrispettivi, beni e ammortamenti, finanziamenti, IMU e F24.</Help></div>
          <div className="actions">
            <button className="btn primary" onClick={() => setShow(true)}><FileText size={15} strokeWidth={1.7} aria-hidden="true" /> Apri il PDF</button>
          </div>
        </>
      )}
    </Sheet>
  );
}

function AccountantReport({ year, onClose }: { year: number; onClose: () => void }) {
  const body = useQuery((d) => {
    const s = acc.packageSummary(d, year);
    return s ? acc.summaryBody(d, s) : '';
  }, [year]);
  useEffect(() => {
    document.body.classList.add('has-report');
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('has-report');
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return createPortal(
    <div className="report-overlay" role="dialog" aria-modal="true" aria-label="Riepilogo per il commercialista">
      <div className="report-toolbar">
        <button className="btn" onClick={onClose}>‹ Indietro</button>
        <button className="btn primary" onClick={() => printPage()}><Printer size={15} strokeWidth={1.7} aria-hidden="true" /> Stampa o salva PDF</button>
      </div>
      <p className="report-hint muted small">Nella finestra di stampa scegli &ldquo;Salva come PDF&rdquo;, poi mandalo per email o WhatsApp.</p>
      {/* contenuto generato dall'app con i testi già sottoposti a escape */}
      <article className="print-report" dangerouslySetInnerHTML={{ __html: body }} />
    </div>,
    document.body,
  );
}
