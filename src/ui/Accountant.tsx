import { useState } from 'react';
import { Segmented, Sheet, useApp, useQuery } from './common';
import { downloadBytes } from './session';
import * as acc from '../domain/accountant';
import { formatDate, todayIso } from '../domain/dates';
import { formatCents } from '../domain/money';

/** Pacchetto per il commercialista: ZIP con riepilogo stampabile e CSV dell'anno. */
export function AccountantSheet({ onClose }: { onClose: () => void }) {
  const { db } = useApp();
  const thisYear = Number(todayIso().slice(0, 4));
  const [year, setYear] = useState(thisYear - (Number(todayIso().slice(5, 7)) <= 6 ? 1 : 0));
  const s = useQuery((d) => acc.packageSummary(d, year), [year]);
  const files = useQuery((d) => acc.packageFiles(d, year).map((f) => f.name), [year]);
  function download() {
    const r = acc.buildPackageZip(db, year);
    if (r) downloadBytes(r.zip, `commercialista-${year}-${todayIso()}.zip`, 'application/zip');
  }
  function print() {
    const r = acc.buildPackageZip(db, year);
    if (!r) return;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    f.srcdoc = r.html;
    f.onload = () => { f.contentWindow?.print(); setTimeout(() => f.remove(), 60000); };
    document.body.appendChild(f);
  }
  return (
    <Sheet title="Pacchetto per il commercialista" onClose={onClose}>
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
              <tr><td>Prelievi netti del titolare</td><td className="num">{formatCents(s.owner_draws)}</td></tr>
              <tr><td>F24 dell&rsquo;anno</td><td className="num">{s.f24.length} · {formatCents(s.f24.reduce((t, f) => t + f.cents, 0))}</td></tr>
            </tbody>
          </table>
          <p className="small muted">Nello ZIP: riepilogo.html (si apre e si stampa in PDF) e {files.length} file CSV per Excel: {files.join(', ')}.</p>
          <div className="actions">
            <button className="btn" onClick={print}>🖨 Stampa il riepilogo</button>
            <button className="btn primary" onClick={download}>📦 Scarica lo ZIP</button>
          </div>
          <p className="small muted">Mandalo per email o WhatsApp dalla cartella Download. Dati aggiornati al {formatDate(todayIso())}.</p>
        </>
      )}
    </Sheet>
  );
}
