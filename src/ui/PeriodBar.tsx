// Periodo della torta e dei flussi nel cruscotto: uno solo per entrambi, ricordato sul telefono.
import { useState } from 'react';
import { Segmented } from './common';
import { PERIODS, isPeriod, type Period } from '../domain/periods';

const PKEY = 'quadra-pie-period';

export function useDashPeriod(): [Period, (p: Period) => void] {
  const [period, setPeriod] = useState<Period>(() => {
    try { const v = localStorage.getItem(PKEY); return isPeriod(v) ? v : '1M'; } catch { return '1M'; }
  });
  return [period, (p) => {
    setPeriod(p);
    try { localStorage.setItem(PKEY, p); } catch { /* comodità */ }
  }];
}

export function PeriodBar({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return <Segmented label="Periodo" value={value} onChange={onChange} options={PERIODS.map((p) => ({ value: p.value, label: p.label }))} />;
}
