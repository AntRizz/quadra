// "Sono indeciso": movimenti che potrebbero essere il pagamento di un abbonamento o di una scadenza.
// L'app non decide da sola: chi la usa conferma ("Sì, è questo") o scarta ("No").
import { Money, useApp, useQuery } from './common';
import { confirmDoubt, listDoubts, rejectDoubt, type DoubtView } from '../domain/matching';
import { formatDate } from '../domain/dates';

export function MatchDoubts() {
  const { db, toast } = useApp();
  const doubts = useQuery((d) => listDoubts(d));
  if (!doubts.length) return null;
  // un movimento può avere più possibili scadenze: si mostrano insieme
  const byTx = new Map<number, DoubtView[]>();
  for (const d of doubts) byTx.set(d.tx_id, [...(byTx.get(d.tx_id) ?? []), d]);
  return (
    <div className="card soft match-doubts">
      <h2>Sono indeciso</h2>
      <p className="small">Questi movimenti potrebbero essere pagamenti che hai in programma. Dimmi tu: se confermi, la prossima volta li riconosco da solo.</p>
      {[...byTx.values()].map((ds) => {
        const tx = ds[0].tx;
        return (
          <div key={ds[0].tx_id} className="match-doubt">
            <p>
              <b>{tx.description}</b> · {formatDate(tx.date)} · <Money cents={tx.amount_cents} />
            </p>
            {ds.map((d) => (
              <div key={d.reminder_id} className="match-doubt-row">
                <p className="small">
                  È {d.reminder.kind === 'abbonamento' ? "l'abbonamento" : 'la scadenza'} <b>{d.reminder.title}</b> (<Money cents={d.reminder.amount_cents} /> del {formatDate(d.due_date)})? <span className="muted">{d.reason[0].toUpperCase() + d.reason.slice(1)}.</span>
                </p>
                <div className="actions left">
                  <button className="btn primary small" onClick={() => { confirmDoubt(db, d.tx_id, d.reminder_id); toast(`Segnato come pagamento di «${d.reminder.title}».`); }}>Sì, è questo</button>
                  <button className="btn small" onClick={() => rejectDoubt(db, d.tx_id, d.reminder_id)}>No</button>
                </div>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
