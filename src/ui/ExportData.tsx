// Altro › Backup › "Copia dei dati": CSV e JSON, per portare i dati altrove.
// PDF ed Excel sono in un posto solo: Altro › Report (la panoramica completa).
import { FileBarChart, FileJson, Sheet as SheetIcon } from 'lucide-react';
import { useApp } from './common';
import { downloadBytes } from './session';
import { exportJson, exportSheets, periods, sheetToCsv } from '../domain/exportData';
import { todayIso } from '../domain/dates';
import { APP_VERSION } from '../version';

export function ExportCard({ onReport }: { onReport: () => void }) {
  const { db, toast } = useApp();
  const today = todayIso();

  function run(f: 'csv' | 'json') {
    try {
      if (f === 'json') downloadBytes(exportJson(db, APP_VERSION), `quadra-dati-${today}.json`, 'application/json');
      else downloadBytes(sheetToCsv(exportSheets(db, periods(today)[0].period, today)[0]), `quadra-movimenti-${today}.csv`, 'text/csv;charset=utf-8');
    } catch (e) {
      toast(`Esportazione non riuscita: ${(e as Error)?.message ?? e}`);
    }
  }
  const ic = { size: 15, strokeWidth: 1.7, 'aria-hidden': true } as const;

  return (
    <div className="card">
      <h2>Copia dei dati</h2>
      <p className="small">Questi file <strong>non</strong> sono cifrati.</p>
      <div className="actions left export-actions">
        <button className="btn" onClick={() => run('csv')}><SheetIcon {...ic} /> CSV</button>
        <button className="btn" onClick={() => run('json')}><FileJson {...ic} /> JSON</button>
        <button className="btn" onClick={onReport}><FileBarChart {...ic} /> PDF ed Excel: Report</button>
      </div>
    </div>
  );
}
