// "Novità": dopo un aggiornamento, una volta sola, cosa è cambiato. Si rivede da Altro › Novità della versione.
// Chi installa ora non la vede (la guida introduttiva basta): il segno si scrive a fine guida.
import { useCallback, useEffect, useState } from 'react';
import { Sheet, useApp, useQuery } from './common';
import { APP_VERSION } from '../version';
import { listAccounts } from '../domain/repo';

export const SEEN = 'seen_version';
const OPEN_EVENT = 'quadra-novita';

/** Note di ogni versione, scritte per chi usa l'app (le più recenti in alto). */
export const NOTES: { version: string; items: string[] }[] = [
  {
    version: '1.15.0',
    items: [
      'Aspetto rinnovato: icone uniformi al posto delle emoji, importi più leggibili (meno vero, centesimi piccoli nei numeri grandi) e righe da toccare al posto dei link.',
      'In basso ora ci sono 5 schede: Importa è in alto in Movimenti. Nel cruscotto le cose da fare (da categorizzare, backup) stanno sotto la liquidità.',
      'Movimenti con l’icona della categoria. Nuovo movimento più veloce: importo grande in alto e le categorie che usi di più a riquadri; etichette, garanzia e note sono in “Altri dettagli”.',
      'Nuovo grafico Flussi del periodo nel cruscotto: da dove arrivano i soldi e dove vanno, al mese, con il Risparmio diviso per conto deposito, investimenti o piano d’accumulo.',
      'Vibrazioni leggere quando cambi una scelta, salvi o elimini (app Android, si spengono in Altro › Aspetto) e animazioni brevi, spente se il telefono ha “riduci movimento”.',
    ],
  },
  {
    version: '1.14.0',
    items: [
      'Giroconto rapido: tocca due conti in alto e poi il +, con ⇄ per invertire. Le icone dei conti ora sono centrate.',
      'Etichette sui giroconti (Piano d’accumulo, Deposito, Conto deposito…): valgono per l’uscita e per l’entrata insieme.',
      'Buoni pasto contati in buoni interi: li carichi per quantità, li spendi a buoni, e il valore del buono può cambiare (quelli già in mano tengono il loro). Il welfare si spende a voucher. Categoria ed etichetta sono automatiche. Un conto che usi già lo passi a buoni da Conti › il conto › Gestisci a buoni.',
      'Promemoria delle spese alle 14 e alle 22: un messaggio gentile, che salta se hai già segnato qualcosa. Toccandolo apri il nuovo movimento. Si spegne da Altro.',
    ],
  },
  {
    version: '1.13.0',
    items: [
      'Abbonamenti e scadenze riconosciuti meglio quando importi l’estratto conto: se hai scritto 22 € e la banca addebita 21,97 €, o il nome non è identico (es. “ESEMPIO* SUBSCRIPTION” invece di “Esempio”), lo abbino lo stesso.',
      'Una spesa qualsiasi dello stesso importo (una cena da 22 €) non viene più scambiata per l’abbonamento, e due abbonamenti dello stesso prezzo prendono ognuno il suo addebito.',
      'Quando non sono sicuro te lo chiedo: “Sono indeciso: questo movimento è l’abbonamento X?”. Rispondi Sì o No dopo l’import o in Piano. Se confermi, la volta dopo lo riconosco da solo; se il prezzo è cambiato aggiorno l’abbonamento.',
    ],
  },
  {
    version: '1.12.0',
    items: [
      'Un solo report, in Altro: il PDF apre con la panoramica (cifre, torte, conti con i loro colori) e continua con tutte le tabelle. Periodi 1M, 2M, 3M, 5M, 1A o Tutto.',
      'Movimenti in tabella: data a numeri, simbolo al posto della categoria, conto nel suo colore e riga del totale.',
      'Piano: “Fatto” anche sulle rate. Dopo un affitto, noleggio o abbonamento ti chiedo se era già tra le Scadenze.',
      'L’elenco dei conti sta solo in Conti. La pubblicità arriva solo dopo la guida introduttiva.',
    ],
  },
  {
    version: '1.11.0',
    items: [
      'Accesso con nome utente e password al posto del PIN. Quando crei un profilo puoi farti suggerire una password efficace e salvarla nel gestore password del telefono: poi entri con l’impronta o con “Usa la password salvata”. Se avevi già un profilo, la tua password è il PIN di sempre: puoi cambiarla da Altro › Backup e sicurezza.',
      'Accedi con Google, senza registrarti: il backup si salva da solo su Google Drive, in uno spazio nascosto che vede solo Quadra, già cifrato (Google non può leggerlo). Parte mezzo minuto dopo l’ultima modifica e subito quando esci dall’app. Su Drive restano l’ultimo salvataggio e una copia al giorno per 7 giorni.',
      'Telefono nuovo o app reinstallata: in “Ripristina da un backup” ti propongo per primi i backup su Google Drive.',
      'Notifiche: Quadra ora ti chiede subito se vuoi gli avvisi delle scadenze. Se Android le blocca, il pulsante ti porta dritto alle impostazioni giuste.',
    ],
  },
  {
    version: '1.10.0',
    items: [
      'Ogni voce pianificata ora si apre con un tocco: scadenze, singole rate di mutui e finanziamenti, F24 dell’IMU. Lo trovi in Piano › Scadenze, nel calendario e nell’elenco “Cosa c’è nel rosso” della liquidità.',
      'Sotto ogni voce vedi da quale conto usciranno i soldi, oppure “conto da scegliere”. Tocca la voce e scegli il conto: per tutte le rate o solo per quella.',
      'Movimenti: tolto il pulsante “Nuovo”, c’è già il + in basso che resta lì mentre scorri (e parte dal conto scelto in alto).',
      'Selezione come nelle altre app: tieni premuto un movimento per selezionarlo e scegline altri con un tocco, oppure usa il simbolo ✓ in alto. Il + si nasconde finché selezioni.',
      'Movimenti più semplici: sotto i conti scegli il periodo (Tutto, 1M, 2M, 3M, 5M, 1A) e tocchi una categoria per vedere solo quella. Tolti ricerca, mesi, etichette e filtri salvati.',
      'Mutui e prestiti: in cima alla scheda scegli da quale conto escono le rate, e nell’elenco vedi “rate da…”. Al posto dei pulsanti “+ Aggiungi” e “+ Nuovo conto” c’è un + tondo accanto al titolo.',
      'Import recenti raggruppati per mese; i saldi scritti a mano sono raccolti in fondo.',
      'Un solo cruscotto: al posto di Statistiche e degli altri grafici c’è una torta con entrate, spese e totale, per 1M, 2M, 3M, 5M o 1A. Tocca una fetta per vedere le voci.',
      'Nuovo in Altro › Report del periodo: entrate, spese e totale di 1M, 2M, 3M, 5M o 1A, da salvare in PDF o in Excel (con categorie, mese per mese, dove spendi, spese più grandi e movimenti).',
      'Profili: se sul telefono ne hai più di uno, puoi eliminarne uno dalla schermata di accesso (scegli il profilo, poi “Elimina questo profilo”) oppure da Altro › il tuo profilo › Modifica. Chiede la password di quel profilo per conferma; l’ultimo profilo rimasto non si può eliminare.',
    ],
  },
  {
    version: '1.9.0',
    items: [
      'Nuova scheda in apertura, al posto di “Ti restano da spendere”: la liquidità di oggi (senza conti deposito, investimenti e fondi pensione) e sotto una barra in proporzioni esatte. Il verde è la parte libera, il rosso quella già impegnata da scadenze, rate, F24, abbonamenti e canoni.',
      'Con i bottoni 1D, 5D, 1M, 3M, 6M e 1Y scegli fino a quando contare le uscite: il periodo parte sempre da oggi. Se gli impegni superano la liquidità la barra diventa tutta rossa e ti dico di quanto, senza cifre negative.',
      'Abbonamenti: ora puoi aggiungerli a mano con la data di rinnovo, ed entrano subito nel piano. Quando l’import ritrova gli stessi addebiti li collego a quello che hai scritto, senza doppioni. Se ne chiudi uno, scrivi la data dell’ultimo pagamento ed eventuali conguagli.',
      'Nuova sezione Piano › Affitti e noleggi: affitto di casa, noleggio auto a lungo termine e altri noleggi, con canone, durata, rinnovo tacito, preavviso di disdetta, cauzione, chilometri inclusi e riscatto. I canoni entrano nel piano e ti avviso in tempo per la disdetta.',
    ],
  },
  {
    version: '1.8.1',
    items: [
      'Notifiche delle scadenze di nuovo funzionanti su Android: il tasto per attivarle non dà più l’errore “is not implemented on android”.',
    ],
  },
  {
    version: '1.8.0',
    items: [
      'Quadra è più semplice: abbiamo tolto la scheda Impresa, l’aiuto AI, la lista della Spesa, i gruppi di Insieme e i Calcolatori. Torneranno più avanti, rifatti meglio. I dati che avevi inserito restano nel tuo archivio e nei backup.',
      'Spese condivise nel movimento, prestiti tra persone, immobili e IMU restano dove li trovavi.',
      'Se una schermata si blocca puoi copiare il rapporto dell’errore o mandarcelo con WhatsApp: contiene solo dove si è fermata l’app e il modello del telefono, mai i tuoi dati.',
      'Più leggibile: pulsanti con un nome anche per chi usa la lettura dello schermo e testi che seguono la dimensione del carattere del telefono.',
    ],
  },
];

export function openWhatsNew() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

/** Segna la versione come vista senza avvisare le schermate (non è una modifica dei dati: niente pallino del backup). */
export function markSeen(db: { run: (sql: string, p: string[], notify: boolean) => unknown }) {
  db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [SEEN, APP_VERSION], false);
}

export function WhatsNew() {
  const { db, session } = useApp();
  const ready = useQuery((d) => listAccounts(d).length > 0 && d.getMeta('tour_done') != null);
  const seen = useQuery((d) => d.getMeta(SEEN));
  const [open, setOpen] = useState(false);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    if (session.ephemeral || !ready || closed || seen === APP_VERSION) return;
    if (NOTES.some((n) => n.version === APP_VERSION)) setOpen(true);
    else markSeen(db);
  }, [ready, seen, closed, db, session.ephemeral]);

  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, on);
    return () => window.removeEventListener(OPEN_EVENT, on);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setClosed(true);
    if (!session.ephemeral) {
      markSeen(db);
      void session.flush();
    }
  }, [db, session]);

  if (!open) return null;
  return (
    <Sheet title="Novità di Quadra" onClose={close}>
      {NOTES.slice(0, 3).map((n) => (
        <div key={n.version}>
          <h3>Versione {n.version}</h3>
          <ul className="whats-new">
            {n.items.map((t) => <li key={t}>{t}</li>)}
          </ul>
        </div>
      ))}
      <div className="actions">
        <button className="btn primary" onClick={close}>Ho capito</button>
      </div>
    </Sheet>
  );
}
