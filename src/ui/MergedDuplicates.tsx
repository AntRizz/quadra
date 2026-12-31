// Doppioni dell'import: quelli uniti da soli (ognuno si annulla) e quelli su cui l'app chiede conferma.
import { Money, useApp, useQuery } from './common';
import { answerMergeDoubt, listMergeDoubts, listMerges, undoAllMerges, undoMerge, type MergeView } from '../domain/autoMerge';
import { listSetAside, restoreAllSetAside, restoreSetAside } from '../domain/bankImport';
import { formatDate } from '../domain/dates';

type Brief = MergeView['hand'][number];

function Items({ items }: { items: Brief[] }) {
  return (
    <>
      {items.map((t, i) => (
        <span key={i}>{i > 0 ? ' + ' : ''}&laquo;{t.description || 'senza descrizione'}&raquo; <Money cents={t.amount_cents} /></span>
      ))}
    </>
  );
}

const GONE = 'Non si può più annullare: nel frattempo quel movimento è stato cancellato o spostato.';

/** Cosa è stato unito da solo in un import. */
export function MergedList({ batchId }: { batchId: number }) {
  const { db, toast } = useApp();
  const merges = useQuery((d) => listMerges(d, batchId), [batchId]);
  if (!merges.length) return null;
  const undo = (id: number) => toast(undoMerge(db, id) ? 'Unione annullata: ci sono di nuovo tutti e due.' : GONE);
  const undoAll = () => {
    const n = undoAllMerges(db, batchId);
    toast(n === merges.length ? 'Unioni annullate: tutto com’era.' : `${n} annullate. ${GONE}`);
  };
  return (
    <div className="card soft match-doubts">
      <h2>{merges.length === 1 ? 'L’avevi già scritto: unito' : `Li avevi già scritti: ${merges.length} uniti`}</h2>
      <p className="small">Resta un movimento solo, con l&rsquo;importo della banca e le tue categorie e note.</p>
      {merges.map((m) => (
        <div key={m.id} className="match-doubt">
          <p className="small">Tuo: <Items items={m.hand} /></p>
          <p className="small">Banca: <Items items={m.bank} /> <span className="muted">del {formatDate(m.bank[0].date)}</span></p>
          <div className="actions left">
            <button className="btn small" onClick={() => undo(m.id)} aria-label={`Annulla l’unione di ${m.hand[0].description || 'questo movimento'}`}>Annulla</button>
          </div>
        </div>
      ))}
      {merges.length > 1 && <div className="actions left"><button className="btn small" onClick={undoAll}>Annulla tutte le unioni</button></div>}
    </div>
  );
}

/** Voci scritte a mano tolte da un import perché la banca non le ha: si rimettono con un tocco. */
export function SetAsideList({ batchId }: { batchId: number }) {
  const { db, toast } = useApp();
  const items = useQuery((d) => listSetAside(d, batchId), [batchId]);
  if (!items.length) return null;
  return (
    <div className="card soft match-doubts">
      <h2>{items.length === 1 ? 'Tolta 1 voce scritta a mano' : `Tolte ${items.length} voci scritte a mano`}</h2>
      <p className="small">Non erano nel file della banca. Se una era giusta, rimettila: i prossimi import non la toccheranno più.</p>
      <ul className="list">
        {items.map((t) => (
          <li key={t.id} className="row">
            <div>
              <div className="row-title">{t.description || 'senza descrizione'}</div>
              <div className="row-sub">{formatDate(t.date)} · <Money cents={t.amount_cents} calm /></div>
            </div>
            <button className="btn small" onClick={() => toast(restoreSetAside(db, t.id) ? 'Rimessa tra i movimenti.' : 'Non si può più rimettere.')} aria-label={`Rimetti ${t.description || 'questa voce'}`}>Rimetti</button>
          </li>
        ))}
      </ul>
      {items.length > 1 && <div className="actions left"><button className="btn small" onClick={() => toast(`Rimesse ${restoreAllSetAside(db, batchId)} voci.`)}>Rimettile tutte</button></div>}
    </div>
  );
}

/** "Forse l'hai già scritto": abbinamenti possibili ma non certi. */
export function MergeDoubts() {
  const { db, toast } = useApp();
  const doubts = useQuery((d) => listMergeDoubts(d));
  if (!doubts.length) return null;
  return (
    <div className="card soft match-doubts">
      <h2>Forse l&rsquo;hai già scritto</h2>
      <p className="small">Non sono sicuro che sia la stessa spesa. Se rispondi Sì ne resta una sola, con l&rsquo;importo della banca.</p>
      {doubts.map((d) => (
        <div key={`${d.bank.join()}|${d.hand.join()}`} className="match-doubt">
          <p className="small">Tuo: <Items items={d.handItems} /> <span className="muted">del {formatDate(d.handItems[0].date)}</span></p>
          <p className="small">Banca: <Items items={d.bankItems} /> <span className="muted">del {formatDate(d.bankItems[0].date)}</span></p>
          <div className="actions left">
            <button className="btn primary small" onClick={() => toast(answerMergeDoubt(db, d, true) ? 'Uniti in un movimento solo.' : 'Questi movimenti sono cambiati: controllali nell’elenco.')}>Sì, è la stessa</button>
            <button className="btn small" onClick={() => answerMergeDoubt(db, d, false)}>No, sono diverse</button>
          </div>
        </div>
      ))}
    </div>
  );
}
