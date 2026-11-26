import { useQuery } from './common';
import { monthPace } from '../domain/stats';
import { formatCents } from '../domain/money';
import { PaceChart, type PaceSeries } from './charts';

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const monthName = (ym: string) => MESI[Number(ym.slice(5, 7)) - 1];

/** Spesa del mese giorno per giorno, confrontata con il mese scorso e con la media dei 3 mesi prima. */
export function PaceCard({ bare }: { bare?: boolean }) {
  const p = useQuery((db) => monthPace(db));
  const series: PaceSeries[] = [];
  if (p.avg3) series.push({ name: 'Media 3 mesi', values: p.avg3, cls: 'avg' });
  series.push({ name: monthName(p.prev_month)[0].toUpperCase() + monthName(p.prev_month).slice(1), values: p.prev, cls: 'prev' });
  series.push({ name: 'Questo mese', values: p.current, cls: 'now' });
  const now = p.current[p.current.length - 1] ?? 0;
  const ref = p.avg3 ?? p.prev;
  const cmp = now - (ref[p.today - 1] ?? 0);
  const refName = p.avg3 ? 'della media' : 'del mese scorso';
  // stima a fine mese: speso finora + quello che di solito si spende nei giorni che mancano
  const projected = now + Math.max(0, (ref[p.days - 1] ?? 0) - (ref[p.today - 1] ?? 0));
  const hasHistory = ref.some((v) => v > 0);
  const body = (
    <>
      <PaceChart
        days={p.days}
        series={series}
        label="Spesa cumulata del mese, giorno per giorno"
        render={(d) =>
          d == null ? (
            <>
              <span className="line-value">{formatCents(now)}</span>
              {hasHistory ? (
                <span className={`line-change ${cmp <= 0 ? 'better' : 'worse'}`}>
                  {formatCents(Math.abs(cmp))} {cmp <= 0 ? 'in meno' : 'in più'} {refName} al {p.today}
                </span>
              ) : null}
              <span className="line-date">{hasHistory ? `a fine mese circa ${formatCents(projected)}` : 'spesa da inizio mese'}</span>
            </>
          ) : (
            <>
              <span className="line-value">Giorno {d + 1}</span>
              <span className="line-date pace-read">
                {d < p.current.length ? <>questo mese <strong>{formatCents(p.current[d])}</strong> · </> : null}
                {series.filter((s) => s.cls !== 'now').map((s) => `${s.name.toLowerCase()} ${formatCents(s.values[d])}`).join(' · ')}
              </span>
            </>
          )
        }
      />
    </>
  );
  if (bare) return body;
  return (
    <div className="card">
      <h2>Spesa di {monthName(p.month)}, giorno per giorno</h2>
      {body}
    </div>
  );
}
