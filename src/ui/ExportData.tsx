// Altro › Backup › "Esporta i dati": PDF, Excel, CSV e JSON, con il periodo dei movimenti.
import { useState } from 'react';
import { FileJson, FileSpreadsheet, FileText, Sheet as SheetIcon } from 'lucide-react';
import { Segmented, useApp } from './common';
import { downloadBytes } from './session';
import { exportJson, exportSheets, periods, sheetToCsv, sheetsToXlsx } from '../domain/exportData';
import { todayIso } from '../domain/dates';
import { APP_VERSION } from '../version';

type Format = 'pdf' | 'xlsx' | 'csv' | 'json';

export function ExportCard() {
  const { db, toast } = useApp();
  const today = todayIso();
  const options = periods(today);
  const [key, setKey] = useState('tutto');
  const [busy, setBusy] = useState<Format | null>(null);
  const period = (options.find((o) => o.key === key) ?? options[0]).period;
  const suffix = key === 'tutto' ? today : key === '12mesi' ? `ultimi-12-mesi-${today}` : period.from!.slice(0, 4);

  async function run(f: Format) {
    setBusy(f);
    try {
      if (f === 'json') {
        downloadBytes(exportJson(db, APP_VERSION), `quadra-dati-${today}.json`, 'application/json');
        return;
      }
      const sheets = exportSheets(db, period, today);
      if (f === 'csv') downloadBytes(sheetToCsv(sheets[0]), `quadra-movimenti-${suffix}.csv`, 'text/csv;charset=utf-8');
      else if (f === 'xlsx') downloadBytes(sheetsToXlsx(sheets), `quadra-${suffix}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      else {
        const { sheetsToPdf } = await import('../domain/exportPdf');
        let profile: string | undefined;
        try {
          profile = (JSON.parse(db.getMeta('profile') ?? 'null') as { name?: string } | null)?.name;
        } catch {
          profile = undefined;
        }
        const pdf = await sheetsToPdf(sheets, { title: 'I miei dati', period: period.label, profile, today });
        downloadBytes(pdf, `quadra-${suffix}.pdf`, 'application/pdf');
      }
    } catch (e) {
      toast(`Esportazione non riuscita: ${(e as Error)?.message ?? e}`);
    } finally {
      setBusy(null);
    }
  }

  const Btn = ({ f, label, icon }: { f: Format; label: string; icon: React.ReactNode }) => (
    <button className="btn" disabled={busy != null} onClick={() => void run(f)}>{icon} {busy === f ? 'Preparo…' : label}</button>
  );
  const ic = { size: 15, strokeWidth: 1.7, 'aria-hidden': true } as const;

  return (
    <div className="card">
      <h2>Esporta i dati</h2>
      <p className="small">Copie da leggere o da dare al commercialista. Attenzione: questi file <strong>non</strong> sono cifrati. Per spostare Quadra su un altro telefono usa il backup.</p>
      <div className="field">
        <span className="field-label">Movimenti da includere</span>
        <Segmented label="Periodo" value={key} onChange={setKey} options={options.map((o) => ({ value: o.key, label: o.key === 'tutto' ? 'Tutti' : o.key === '12mesi' ? '12 mesi' : o.period.label.replace('Anno ', '') }))} />
      </div>
      <div className="actions left export-actions">
        <Btn f="pdf" label="PDF" icon={<FileText {...ic} />} />
        <Btn f="xlsx" label="Excel" icon={<FileSpreadsheet {...ic} />} />
        <Btn f="csv" label="CSV" icon={<SheetIcon {...ic} />} />
        <Btn f="json" label="JSON" icon={<FileJson {...ic} />} />
      </div>
      <p className="small muted">PDF ed Excel: movimenti, conti con i saldi, mutui e prestiti, scadenze dei prossimi 12 mesi e obiettivi. CSV: i movimenti (si apre in Excel o Fogli Google). JSON: tutto l&rsquo;archivio, per portarlo in un altro programma.</p>
    </div>
  );
}
