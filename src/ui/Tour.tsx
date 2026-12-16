// Guida introduttiva: pochi passi che illuminano i tasti principali e spiegano a cosa servono.
// Parte da sola una volta per archivio (anche per chi usa già Quadra), si salta con un tocco
// e si rivede da Altro › Guida introduttiva. Non tocca i dati: ricorda solo di essere stata vista.
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { useApp, useQuery } from './common';
import { listAccounts } from '../domain/repo';
import { markSeen } from './WhatsNew';

const DONE = 'tour_done';
const START_EVENT = 'quadra-tour';
/** La guida è finita o saltata: da qui può comparire la pubblicità. */
export const TOUR_DONE_EVENT = 'quadra-tour-done';

/** Fa ripartire la guida (da Altro). */
export function startTour() {
  window.dispatchEvent(new Event(START_EVENT));
}

interface Step {
  target?: string; // valore di data-tour del tasto da illuminare
  title: string;
  text: string;
}

const STEPS: Step[] = [
  { title: 'Benvenuto in Quadra', text: 'In un minuto ti mostro dove trovi le cose. Puoi saltare quando vuoi e rivedere la guida da Altro › Guida introduttiva.' },
  { target: 'cruscotto', title: 'Cruscotto', text: 'La situazione a colpo d’occhio: liquidità di oggi, la torta di entrate e spese, gli avvisi e il patrimonio.' },
  { target: 'aggiungi', title: 'Aggiungi a mano', text: 'Con il + scrivi una spesa o un’entrata appena la fai: importo, conto e categoria. Su un conto di buoni pasto ti chiedo quanti buoni, sul welfare quali voucher. Alle 14 e alle 22 ti ricordo con un messaggio di segnare le spese, se non l’hai già fatto.' },
  { target: 'striscia', title: 'Scegli i conti e fai un giroconto', text: 'Tocca uno o più conti in alto per guardare solo quelli. Toccane due e poi il +: è un giroconto dal primo al secondo (⇄ inverte). Puoi dargli un’etichetta, come Piano d’accumulo o Conto deposito, che vale per l’uscita e per l’entrata.' },
  { target: 'importa', title: 'Importa l’estratto conto', text: 'Carica il file della banca (CSV, Excel, XML…). Se una spesa l’avevi già scritta a mano, Quadra la segnala come possibile doppione e le unisci con un tocco.' },
  { target: 'movimenti', title: 'Movimenti', text: 'Tutti i movimenti, in lista, tabella o calendario. Scegli il periodo e la categoria; dopo un import confermi le categorie e unisci i doppioni.' },
  { target: 'conti', title: 'Conti', text: 'Conti, carte, contanti, buoni pasto, welfare e investimenti, ognuno con il suo colore e saldo. I buoni pasto li vedi anche contati (es. 12 buoni). Qui sotto trovi anche mutui, obiettivi e immobili.' },
  { target: 'piano', title: 'Piano', text: 'Scadenze e rate, abbonamenti, affitti e noleggi, budget del mese e previsione.' },
  { target: 'occhio', title: 'Nascondi i saldi', text: 'Tocca l’occhio per coprire tutti gli importi, ad esempio se usi Quadra davanti ad altri. Ritoccalo per vederli di nuovo.' },
  { target: 'backup', title: 'Backup', text: 'I dati stanno su questo telefono (e su Google Drive, se lo colleghi). Il pallino arancione ti ricorda che ci sono modifiche non ancora salvate in un file di backup: toccalo ogni tanto.' },
  { target: 'altro', title: 'Altro', text: 'Scarica il report in PDF o Excel, attiva le notifiche delle scadenze e il promemoria delle spese, cambia la password, collega Google Drive e mandaci un feedback.' },
];

export function Tour({ onStart }: { onStart: () => void }) {
  const { db, session } = useApp();
  const ready = useQuery((d) => listAccounts(d).length > 0); // non durante la prima configurazione
  const done = useQuery((d) => d.getMeta(DONE) != null);
  const [step, setStep] = useState<number | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  // vista in questa apertura: il segno nei dati si scrive senza avvisare le schermate, quindi lo ricordo anche qui
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    if (ready && !done && !seen && step == null) setStep(0);
  }, [ready, done, seen, step]);

  useEffect(() => {
    const on = () => {
      onStart();
      setStep(0);
    };
    window.addEventListener(START_EVENT, on);
    return () => window.removeEventListener(START_EVENT, on);
  }, [onStart]);

  const finish = useCallback(() => {
    setSeen(true);
    setStep(null);
    // senza notifica: vedere la guida non è una modifica dei dati (niente pallino del backup)
    db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [DONE, new Date().toISOString()], false);
    // prima guida di un archivio nuovo: le novità della versione installata non servono
    if (!done) markSeen(db);
    void session.flush();
    window.dispatchEvent(new Event(TOUR_DONE_EVENT));
  }, [db, session, done]);

  const s = step == null ? null : STEPS[step];
  const measure = useCallback(() => {
    if (!s?.target) return setBox(null);
    const el = [...document.querySelectorAll<HTMLElement>(`[data-tour="${s.target}"]`)].find((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed');
    setBox(el ? el.getBoundingClientRect() : null);
  }, [s]);

  useLayoutEffect(() => {
    measure();
    if (!s) return;
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [s, measure]);

  useEffect(() => {
    if (step == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
      if (e.key === 'ArrowRight') setStep((x) => (x == null ? x : Math.min(STEPS.length - 1, x + 1)));
      if (e.key === 'ArrowLeft') setStep((x) => (x == null ? x : Math.max(0, x - 1)));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, finish]);

  if (step == null || !s) return null;
  const last = step === STEPS.length - 1;
  const pad = 6;
  // la scheda sta dalla parte opposta al tasto illuminato
  const cardAtTop = !!box && box.top > window.innerHeight / 2;

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {box ? (
        <div className="tour-spot" style={{ top: box.top - pad, left: box.left - pad, width: box.width + 2 * pad, height: box.height + 2 * pad }} aria-hidden="true" />
      ) : (
        <div className="tour-dim" aria-hidden="true" />
      )}
      <div className={`tour-card ${box ? (cardAtTop ? 'top' : 'bottom') : 'center'}`}>
        <p className="tour-count small muted">{step + 1} di {STEPS.length}</p>
        <h2 id="tour-title">{s.title}</h2>
        <p>{s.text}</p>
        <div className="tour-actions">
          {last ? <span /> : <button className="btn" onClick={finish}>Salta</button>}
          <span className="tour-nav">
            {step > 0 && <button className="btn" onClick={() => setStep(step - 1)}>Indietro</button>}
            <button className="btn primary" onClick={() => (last ? finish() : setStep(step + 1))} autoFocus>{last ? 'Ho capito' : 'Avanti'}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
