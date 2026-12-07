# Quadra · finanza personale, familiare e d'impresa

Quadra è un'app per tenere i conti di casa e di una piccola impresa (anche agricola) **senza mandare i propri dati a nessuno**.
Si importano gli estratti conto della banca, Quadra li ordina, li categorizza e calcola budget, scadenze, previsioni, patrimonio e tasse stimate.
Tutto resta **sul telefono di chi la usa**, cifrato con il suo PIN.

<p align="center">
  <img src="docs/screenshot/03-cruscotto.jpg" width="230" alt="Cruscotto">
  <img src="docs/screenshot/10-movimenti.jpg" width="230" alt="Movimenti">
  <img src="docs/screenshot/50-impresa-fatture.jpg" width="230" alt="Impresa, fatture">
</p>

| | |
| --- | --- |
| **Sito (PWA)** | https://antrizz.github.io/quadra/ |
| **Android** | stessa app impacchettata con Capacitor, in preparazione per Google Play |
| **iPhone e iPad** | il sito aggiunto alla schermata Home da Safari |
| **Versione descritta** | 1.5.1 (vedi `src/version.ts`) |
| **Roadmap** | [docs/ROADMAP.md](docs/ROADMAP.md) |

> **Come leggere questo documento.** Le sezioni sono numerate (es. **4.2 Budget**) così si può commentare punto per punto: "in 4.2 non mi piace…".
> Tutte le schermate sono prese dall'app vera con i **dati di esempio inventati** (la famiglia "Mario Rossi", l'"Azienda agricola Esempio" con partita IVA di fantasia, fatture finte dei test). Nessun dato reale.
> Per rifarle dopo una modifica: `npm run build && npm run readme:shots`.

---

## Indice

**Parte A · Usare Quadra**

1. [Primo avvio](#1-primo-avvio)
2. [Cruscotto](#2-cruscotto)
3. [Movimenti](#3-movimenti)
4. [Importa](#4-importa)
5. [Conti, patrimonio e obiettivi](#5-conti-patrimonio-e-obiettivi)
6. [Piano](#6-piano)
7. [Impresa](#7-impresa)
8. [Altro: backup, categorie, regole, AI, feedback](#8-altro)
9. [Aspetto: tema chiaro e scuro, saldi nascosti](#9-aspetto)
10. [Tre esempi d'uso dall'inizio alla fine](#10-tre-esempi-duso)

**Parte B · Come funziona dentro**

11. [Privacy: nessun dato raccolto](#11-privacy-nessun-dato-raccolto)
12. [Architettura](#12-architettura)
13. [Struttura del codice](#13-struttura-del-codice)
14. [Sviluppo in locale](#14-sviluppo-in-locale)
15. [Pubblicazione](#15-pubblicazione)
16. [Installazione sul telefono](#16-installazione-sul-telefono)
17. [Regole per chi contribuisce](#17-regole-per-chi-contribuisce)
18. [Limiti noti e punti aperti](#18-limiti-noti-e-punti-aperti)
19. [Licenza](#19-licenza)

---

# Parte A · Usare Quadra

La barra in basso ha le schede **Cruscotto · Movimenti · Importa · Conti · Piano · Altro**. La scheda **Impresa** compare solo dopo aver attivato la partita IVA (vedi [7](#7-impresa)).
In alto ci sono sempre quattro tasti: **Backup** (con la spia verde, arancio o rossa), **Blocca**, **Nascondi** i saldi e la **luna** per il tema scuro. Il tasto rotondo **+** in basso a destra aggiunge un movimento a mano.

## 1. Primo avvio

<table><tr>
<td width="33%"><img src="docs/screenshot/01-benvenuto.jpg" alt="Schermata iniziale"></td>
<td width="33%"><img src="docs/screenshot/02-guida.jpg" alt="Guida introduttiva"></td>
<td width="33%" valign="top">

**1.1 Creare l'archivio.** Si scrive il proprio nome, si sceglie un colore e un **PIN**. Subito dopo Quadra mostra un **codice di recupero**: serve se si dimentica il PIN, va conservato fuori dal telefono.

**1.2 Provarla senza impegno.** "Prima dai un'occhiata con dati di esempio" apre una famiglia inventata: niente viene salvato. Un riquadro in alto lo ricorda, con il tasto "Crea il mio archivio".

**1.3 Ripristinare.** "Ripristina da un file di backup" riapre un `.finbak` fatto su un altro telefono.

**1.4 Guida introduttiva.** Al primo avvio una guida di 10 passi indica dove sono le cose. Si salta con un tocco e si rivede da *Altro › Guida introduttiva*.

**1.5 Configurazione guidata.** Con un archivio nuovo Quadra chiede quali conti si hanno (conto corrente, carta, contanti…) e li crea già pronti.

</td></tr></table>

## 2. Cruscotto

È la pagina di apertura: dice in un colpo d'occhio come stanno i soldi.

<table><tr>
<td width="33%"><img src="docs/screenshot/03-cruscotto.jpg" alt="Cruscotto, parte alta"></td>
<td width="33%"><img src="docs/screenshot/04-cruscotto-giu.jpg" alt="Cruscotto, riquadri"></td>
<td width="33%"><img src="docs/screenshot/05-cruscotto-giu2.jpg" alt="Cruscotto, patrimonio nel tempo"></td>
</tr></table>

**2.1 Scelta dei conti.** La fila di bottoni in alto ("Tutti", "Carta prepagata", "Contanti"…) scorre di lato: toccando un conto tutto il cruscotto si ricalcola solo su quello.

**2.2 Da categorizzare.** "12 movimenti da categorizzare →" porta dritto ai movimenti senza categoria.

**2.3 Ti restano da spendere.** Quanto resta del budget del mese, togliendo le spese fatte e quelle già in agenda ("Da pagare"). Il "?" spiega il calcolo.

**2.4 Avvisi.** Scadenze vicine (es. "TARI: scade tra 3 giorni"), budget sforati, rate in arrivo.

**2.5 Patrimonio netto.** Liquidità + investimenti − debiti, con la barra delle parti.

**2.6 Riquadri.** Liquidità, investimenti, entrate e uscite del mese, uscite a 7 / 30 giorni / 12 mesi, **saldo minimo dei prossimi 30 giorni** (il giorno in cui il conto sarà più basso), interessi annui stimati su mutui e fidi, avanzamento degli **obiettivi**.

**2.7 Liquidità prevista e patrimonio nel tempo.** Grafico a 3 o 12 mesi con le entrate e uscite già note (scadenze, rate, fatture aperte, F24, IMU); grafico del patrimonio a 1 o 3 anni; spesa del mese giorno per giorno.

> **Esempio.** Mario apre Quadra il 7 dicembre: vede che la TARI da 160 € scade tra 3 giorni, che il saldo più basso del mese sarà 4.641 € il 1° gennaio (dopo la rata del mutuo) e che per le vacanze servono 157 € al mese.

### 2.8 Statistiche

<table><tr>
<td width="33%"><img src="docs/screenshot/06-statistiche.jpg" alt="Statistiche"></td>
<td width="33%"><img src="docs/screenshot/06b-statistiche-giu.jpg" alt="Statistiche, andamento"></td>
<td width="33%" valign="top">

Il secondo bottone in alto, **📊 Statistiche**, apre l'analisi di un periodo (1 mese, 3, 6, anno, ultimo anno, tutto o date scelte), confrontato con il periodo precedente:

- entrate, uscite, risparmio e percentuale risparmiata;
- spesa media al mese e al giorno;
- **Andamento** (mese, saldo, flussi, categorie), **Torte** e **Classifiche** delle categorie e dei negozi;
- tasto **PDF** per stampare o mandare il riepilogo.

</td></tr></table>

## 3. Movimenti

Tutte le entrate e uscite di tutti i conti.

<table><tr>
<td width="25%"><img src="docs/screenshot/10-movimenti.jpg" alt="Lista"></td>
<td width="25%"><img src="docs/screenshot/11-movimenti-tabella.jpg" alt="Tabella"></td>
<td width="25%"><img src="docs/screenshot/12-movimenti-calendario.jpg" alt="Calendario"></td>
<td width="25%"><img src="docs/screenshot/13-movimento.jpg" alt="Dettaglio movimento"></td>
</tr></table>

**3.1 Tre viste.** **Lista** raggruppata per giorno, **Tabella** ordinabile per data, descrizione, categoria e conto, **Calendario** del mese con il totale di ogni giorno ed entrate, uscite e importi "in arrivo". Il calendario si può guardare per un solo conto.

**3.2 Cercare e filtrare.** Ricerca nella descrizione, filtro per mese, per categoria e per **etichette**. "Seleziona" permette di cambiare categoria o cancellare molti movimenti insieme.

**3.3 Il dettaglio di un movimento.** Uscita/entrata, importo, data, descrizione, categoria e **conto**. Si può:

- **spostarlo su un altro conto** toccando un bottone della striscia dei conti (che scorre di lato come nel cruscotto): i saldi dei due conti si aggiornano, e uno scontrino diviso si sposta con tutte le sue parti;

- spuntare "**Usa sempre questa categoria** per…": Quadra crea una regola e la applica anche in futuro;
- aggiungere **etichette** (es. "vacanze 2026");
- segnare una **garanzia** (24 mesi o altra data) e allegare lo scontrino;
- **dividere uno scontrino** su più categorie (es. spesa al supermercato: 18,40 € di cibo per animali e il resto di alimentari). Il totale resta quello della banca;
- segnarlo come **spesa condivisa** ("ho pagato anche per altri"): le quote degli altri diventano crediti da riscuotere.

> **Esempio.** Uno scontrino del supermercato da 80 € contiene 18,40 € di cibo per il gatto. Si apre il movimento, "Dividi": 61,60 € in Alimentari › Spesa e 18,40 € in Famiglia e figli › Animali. Nelle statistiche le due cifre finiscono nelle categorie giuste.

## 4. Importa

Si caricano i file scaricati dall'home banking: niente open banking, niente password della banca.

<table><tr>
<td width="33%"><img src="docs/screenshot/20-importa.jpg" alt="Importa"></td>
<td width="33%"><img src="docs/screenshot/21-importa-anteprima.jpg" alt="Controllo colonne"></td>
<td width="33%"><img src="docs/screenshot/22-importa-anteprima-giu.jpg" alt="Anteprima"></td>
</tr></table>

**4.1 Tre passi.** (1) Si tocca il **conto** di destinazione nella striscia di bottoni che scorre di lato, (2) si sceglie il **file della banca**, (3) si **controllano le colonne**: data, descrizione, importo (una colonna o Dare/Avere), commissioni, stato dell'operazione. Quadra le riconosce da solo e si ricorda la scelta per quel conto.

**4.2 Formati.** CSV (anche con separatori e codifiche diversi), Excel `.xlsx` e i formati standard **CAMT.053, OFX/QFX, QIF, MT940**. Provati: Revolut, Satispay, BancoPosta/Postepay, BBVA, PayPal, Scalable Capital e banche tradizionali.

**4.3 Controlli automatici.** Duplicati scartati, **giroconti** tra i propri conti riconosciuti, segni invertibili per le carte di credito che scrivono le spese in positivo. I movimenti più vecchi del saldo iniziale del conto finiscono solo nello storico, senza cambiare il saldo.

**4.4 Anteprima e import recenti.** Prima di salvare si vedono i movimenti letti ("3 movimenti letti"); dopo, l'import compare in "Import recenti" e si può annullare.

> **Esempio.** Si scarica da Revolut il CSV di novembre, Importa › "Carta prepagata" › si sceglie il file › Importa. Quadra aggiunge i movimenti, riconosce il giroconto dal conto corrente e categorizza da solo quelli che conosce già.

## 5. Conti, patrimonio e obiettivi

<table><tr>
<td width="25%"><img src="docs/screenshot/30-conti.jpg" alt="Conti"></td>
<td width="25%"><img src="docs/screenshot/30b-conti-giu.jpg" alt="Investimenti e mutui"></td>
<td width="25%"><img src="docs/screenshot/30c-conti-giu2.jpg" alt="Obiettivi, immobili, prestiti"></td>
<td width="25%"><img src="docs/screenshot/31-conto.jpg" alt="Modifica conto"></td>
</tr></table>

**5.1 Conti.** Totale e barra "Da spendere / Risparmi e investimenti", poi i conti a gruppi: **Da spendere** (conti, carte, prepagate, contanti), **Buoni e welfare**, **Risparmi e investimenti**, **Previdenza** (fondo pensione aggiornato dal rendiconto annuale).

**5.2 Modifica di un conto.** Nome, tipo, istituto, colore, **saldo iniziale alla data**, valuta (EUR, USD, GBP, CHF), "Allinea al saldo della banca" per far tornare i conti, "Archiviato" per i conti chiusi.

**5.3 Investimenti.** Portafoglio titoli con prezzo medio di carico, valore aggiornato, plus/minus latenti e realizzate, dividendi e cedole, ripartizione (es. ETF 82 %, Titoli di Stato 18 %).

**5.4 Mutui e prestiti.** Piano di ammortamento con rate pagate e prossima rata (es. "37/300 rate · prossima 1 gen 2027 575,31 €"). Le rate entrano da sole in scadenze e previsioni.

**5.5 Obiettivi.** Una cifra da raggiungere entro una data: Quadra dice quanto versare al mese. "± Versa" sposta soldi dentro o fuori.

**5.6 Immobili e IMU.** Dalla visura si inseriscono case, magazzini, fabbricati rurali e terreni: l'app calcola l'IMU e mette in agenda acconto (16 giugno) e saldo (16 dicembre).

**5.7 Prestiti tra persone.** Soldi prestati o ricevuti da amici e parenti; le restituzioni con il nome della persona sono riconosciute all'import.

> **Esempio.** "Vacanze estive": 1.500 € entro luglio 2027, già messi 400 €. Quadra dice "servono 157,15 € al mese" e lo ricorda anche nel cruscotto.

## 6. Piano

Tutto quello che deve ancora succedere. I bottoni in alto scorrono di lato.

<table><tr>
<td width="25%"><img src="docs/screenshot/40-piano-scadenze.jpg" alt="Scadenze"></td>
<td width="25%"><img src="docs/screenshot/41-piano-abbonamenti.jpg" alt="Abbonamenti"></td>
<td width="25%"><img src="docs/screenshot/42-piano-budget.jpg" alt="Budget"></td>
<td width="25%"><img src="docs/screenshot/43-piano-spesa.jpg" alt="Spesa"></td>
</tr><tr>
<td><img src="docs/screenshot/44-piano-insieme.jpg" alt="Insieme"></td>
<td><img src="docs/screenshot/45-piano-previsione.jpg" alt="Previsione"></td>
<td><img src="docs/screenshot/46-piano-calcolatori.jpg" alt="Calcolatori"></td>
<td></td>
</tr></table>

**6.1 Scadenze.** Bollette, tasse, rate: da pagare, da incassare o solo promemoria, una volta o ripetute. "Fatto" la segna pagata. **Notifiche** sul telefono e "Esporta nel calendario" (`.ics`) per Google Calendar o il Calendario di iPhone.

**6.2 Abbonamenti.** Trovati da soli tra i movimenti che si ripetono: quanti sono, quanto costano al mese e all'anno, quando arriva il prossimo, se il prezzo è **salito o sceso** (es. "diminuito da 65,70 €").

**6.3 Budget.** Un tetto per categoria al mese. La barra chiara è la previsione a fine mese, la linea verticale dice a che punto del mese siamo. Con il **riporto** quello che avanza passa al mese dopo.

**6.4 Spesa.** Lista della spesa con spunta mentre si mette nel carrello, "Spesa fatta" la collega al pagamento; speso del mese contro il tetto, scontrino medio, negozi degli ultimi 3 mesi e consigli per risparmiare.

**6.5 Insieme.** Spese condivise con amici o coinquilini (**Gruppo di spese**, chi deve cosa a chi) e **Collette** con obiettivo. Le richieste di denaro hanno IBAN o PayPal e una causale: quando arriva il bonifico Quadra lo segna pagato da solo. Si possono scambiare via file.

**6.6 Previsione.** Saldo previsto a fine di ogni mese: media di entrate e uscite + scadenze note.

**6.7 Calcolatori.** **Indipendenza finanziaria** (FIRE: quando si potrebbe vivere di rendita, precompilato con i propri dati) e **Piano di accumulo** fino a 30 anni con scenari.

> **Esempio.** Budget "Ristoranti e bar" a 100 € con riporto: a novembre se ne spendono 60, a dicembre il budget disponibile diventa 140 €.

## 7. Impresa

Per chi ha una partita IVA, anche **agricola**. Si attiva da *Altro › Partita IVA e impresa*.

<table><tr>
<td width="33%"><img src="docs/screenshot/68-impresa-profilo.jpg" alt="Profilo impresa"></td>
<td width="33%"><img src="docs/screenshot/32-conti-ambiti.jpg" alt="Conti con ambiti"></td>
<td width="33%"><img src="docs/screenshot/08-cruscotto-ambiti.jpg" alt="Quadratura Casa + Impresa"></td>
</tr></table>

**7.1 Profilo.** Nome, partita IVA (serve a distinguere fatture emesse e ricevute), agricola o no, **regime fiscale** (per l'agricola anche regime speciale IVA art. 34 ed esonero), liquidazione IVA mensile o trimestrale, percentuale di compensazione, **gestione INPS** (coltivatori diretti e IAP, artigiani, commercianti, gestione separata, casse), redditi dominicale e agrario, altri redditi, addizionali, acconti.

**7.2 Casa · Impresa · Insieme.** Ogni conto è "di casa" o "dell'impresa". In alto compare il selettore **Insieme / Casa / Impresa** che filtra tutta l'app. Il cruscotto mostra la **Quadratura**: risultato di casa + risultato dell'impresa = insieme, e quanto l'impresa ha dato alla famiglia nel mese.

<table><tr>
<td width="33%"><img src="docs/screenshot/50-impresa-fatture.jpg" alt="Fatture"></td>
<td width="33%"><img src="docs/screenshot/51-impresa-iva.jpg" alt="IVA"></td>
<td width="33%"><img src="docs/screenshot/52-impresa-tasse.jpg" alt="Tasse"></td>
</tr><tr>
<td><img src="docs/screenshot/53-impresa-finanza.jpg" alt="Finanza"></td>
<td><img src="docs/screenshot/54-impresa-campo.jpg" alt="Campo"></td>
<td><img src="docs/screenshot/55-impresa-lavoro.jpg" alt="Lavoro"></td>
</tr></table>

**7.3 Fatture.** "Carica fatture" legge le **fatture elettroniche** XML (anche `.p7m` firmate e `.zip` del cassetto fiscale). Da incassare, da pagare, scadute; filtro Aperte / Emesse / Ricevute. Quando arriva il bonifico la fattura si collega da sola al movimento.

**7.4 IVA.** IVA da versare nell'anno, trimestre per trimestre (o mese per mese), con vendite, detrazione forfettaria, interessi dell'1 % per i trimestrali e data dell'F24.

**7.5 Tasse.** Stima di imposte e contributi con le regole fiscali dell'anno, e un **salvadanaio delle tasse**: quanto mettere da parte sul conto dell'impresa per pagare gli F24 dei prossimi 12 mesi. Sono **stime**, non sostituiscono il commercialista.

**7.6 Finanza.** Come sta l'impresa (margine 12 mesi, giorni di cassa, crediti scaduti), **cash flow dei prossimi 12 mesi** con scenario peggiore / previsto / migliore, fidi e linee di credito, mutui e finanziamenti, beni e ammortamenti.

**7.7 Campo** (solo agricole). Appezzamenti con coltura e superficie, registro di trattamenti, concimazioni, lavori e raccolte, costo e resa per ettaro, **gasolio agricolo UMA** (litri assegnati e prelievi).

**7.8 Lavoro.** Diario delle ore di chi lavora (titolare, familiari, operai), appezzamenti, persone, riepilogo del mese e costo orario.

**7.9 Commercialista.** Il tasto in alto prepara un **riepilogo dell'anno** stampabile in PDF con totali, IVA, fatture, beni, finanziamenti, IMU e F24, più i CSV di dettaglio.

> **Esempio.** L'Azienda agricola Esempio carica due fatture: una vendita da 3.300 € alla cantina e un acquisto da 642 € dal consorzio. Quadra mostra 3.300 € da incassare (scaduta da 48 giorni → compare in "Crediti scaduti"), 642 € da pagare e 303 € di IVA del 3° trimestre con F24 entro il 16 novembre.

## 8. Altro

<table><tr>
<td width="25%"><img src="docs/screenshot/60-altro.jpg" alt="Altro"></td>
<td width="25%"><img src="docs/screenshot/62-backup.jpg" alt="Backup"></td>
<td width="25%"><img src="docs/screenshot/63-categorie.jpg" alt="Categorie"></td>
<td width="25%"><img src="docs/screenshot/64-regole.jpg" alt="Regole"></td>
</tr><tr>
<td><img src="docs/screenshot/65-aiuto-ai.jpg" alt="Aiuto AI"></td>
<td><img src="docs/screenshot/66-feedback.jpg" alt="Feedback"></td>
<td><img src="docs/screenshot/67-privacy.jpg" alt="Privacy"></td>
<td></td>
</tr></table>

**8.1 Backup, PIN e impronta.** "Scarica backup" crea un file `.finbak` cifrato con il PIN da tenere fuori dal telefono (PC, chiavetta, Drive). Qui si cambia il PIN, si attiva l'impronta (Face ID su iPhone) e si **esportano i dati** in PDF, Excel, CSV o JSON per il commercialista (questi non sono cifrati).

**8.2 Categorie.** Gruppi (Alimentari, Casa, Famiglia e figli…) e voci, da rinominare, eliminare o aggiungere.

**8.3 Regole automatiche.** "Se la descrizione contiene *esselunga* → Alimentari › Spesa". Si creano anche dal dettaglio di un movimento; "Applica ai movimenti senza categoria" le usa sul passato. Qui si scrive anche il proprio nome e cognome, per riconoscere i giroconti verso sé stessi (es. Revolut "To Mario Rossi").

**8.4 Aiuto AI (facoltativo).** Spento di default. Se lo si accende con la **propria** chiave (Anthropic, OpenAI o Google), dopo un import il tasto "Organizza con l'AI" propone le categorie. Le descrizioni partono dal telefono direttamente verso quel fornitore.

**8.5 Partita IVA e impresa.** Vedi [7](#7-impresa).

**8.6 Manda un feedback.** Si scrive il messaggio e si apre WhatsApp (o un'altra app): vengono aggiunti solo versione dell'app e modello del telefono, mai conti o movimenti.

**8.7 Privacy e note legali.** Informativa, termini, avviso sulle stime fiscali.

## 9. Aspetto

<table><tr>
<td width="33%"><img src="docs/screenshot/09-cruscotto-scuro.jpg" alt="Tema scuro"></td>
<td width="33%"><img src="docs/screenshot/07-saldi-nascosti.jpg" alt="Saldi nascosti"></td>
<td width="33%" valign="top">

**9.1 Tema chiaro e scuro.** La luna in alto (o *Altro › Aspetto*) passa al tema notte.

**9.2 Nascondi i saldi.** L'occhio copre tutti gli importi con "•••••", utile se si usa Quadra davanti ad altri. Si ritocca per rivederli.

**9.3 Blocca.** Il lucchetto chiude subito l'archivio: per riaprire serve PIN o impronta.

</td></tr></table>

## 10. Tre esempi d'uso

**10.1 Famiglia: "a fine mese ci arriviamo?"**

1. Importa › Conto corrente › CSV della banca; poi Importa › Carta prepagata › CSV della carta.
2. Cruscotto › "movimenti da categorizzare": si sistemano quelli nuovi spuntando "Usa sempre questa categoria".
3. Piano › Budget: 400 € spesa, 100 € ristoranti con riporto.
4. Ogni settimana si guarda **Ti restano da spendere** e il **saldo minimo dei prossimi 30 giorni**.

**10.2 Coltivatore diretto con partita IVA**

1. Altro › Partita IVA e impresa: agricola, regime speciale IVA, INPS CD/IAP con i contributi annui dall'avviso.
2. Conti › Nuovo conto › "Di chi è: Impresa" per il conto aziendale.
3. Impresa › Fatture › Carica fatture: lo zip del cassetto fiscale.
4. Impresa › Tasse: "Metti da parte" ogni mese quanto indicato dal salvadanaio; "Pagato un F24" quando si paga.
5. A fine anno: **Commercialista** › PDF e CSV da mandare.

**10.3 Vacanza tra amici**

1. Piano › Insieme › **Gruppo di spese** "Vacanza" con i partecipanti.
2. Chi paga una spesa la segna nel gruppo (o dal movimento: "spesa condivisa").
3. "Per chiudere i conti" dice chi deve dare cosa a chi, con IBAN e causale pronti da condividere.

---

# Parte B · Come funziona dentro

## 11. Privacy: nessun dato raccolto

Quadra **non raccoglie alcun dato**. Non c'è un backend, non ci sono analytics, non c'è un account.

| Dato | Dove sta | Chi lo vede |
| --- | --- | --- |
| Movimenti, conti, fatture, allegati | Database SQLite cifrato sul dispositivo (IndexedDB) | Solo chi conosce il PIN |
| Backup `.finbak` | Dove lo salva l'utente | Solo chi conosce il PIN |
| Profilo utente | Nome, avatar e PIN/impronta salvati solo sul telefono, niente email né server | Nessuno |
| Abbonamento | Gestito da Google Play | Google (come per ogni acquisto su Play) |
| Movimenti inviati all'AI | Solo se l'utente accende l'aiuto AI con la sua chiave | Il fornitore AI scelto dall'utente |
| Feedback | Solo il testo scritto, più versione dell'app, modello del telefono e misure dello schermo | Chi l'utente sceglie in WhatsApp (o in un'altra app) |

Garanzie tecniche:

- **Content Security Policy** in `index.html`: `connect-src` permette solo l'app stessa e i tre servizi AI facoltativi; `img-src`, `font-src` e `form-action` non permettono siti esterni.
- **Font inclusi** nell'app (`@fontsource`), nessuna richiesta a Google Fonts.
- **Backup automatico di Android disattivato** (`allowBackup=false`).
- **WebView senza debug** nelle build di rilascio.

Testi legali: [`public/privacy.html`](public/privacy.html) e [`public/termini.html`](public/termini.html).

> **Pubblicità (in programma).** Se nella versione gratuita verrà attivato il banner AdMob, la rete pubblicitaria tratta dati propri (ID pubblicitario). I dati finanziari restano sul telefono, ma informativa, consenso (UMP/GDPR) e scheda "Sicurezza dei dati" di Google Play andranno aggiornati prima. Vedi la [roadmap](docs/ROADMAP.md).

## 12. Architettura

```mermaid
flowchart LR
  subgraph Telefono["Telefono dell'utente"]
    UI["Interfaccia<br/>React + TypeScript"]
    DB[("SQLite in WebAssembly<br/>sql.js, in memoria")]
    VAULT["Cifratura<br/>AES-GCM 256<br/>chiave da PIN (PBKDF2)"]
    IDB[("IndexedDB<br/>archivio cifrato")]
    FILE["File .finbak<br/>backup cifrato"]
    UI <--> DB
    DB -- "dopo ogni modifica" --> VAULT --> IDB
    VAULT --> FILE
  end
  BANCA["Estratti conto<br/>CSV, XLSX, CAMT, OFX, QIF, MT940"] -- "import dal file" --> UI
  UI -. "solo se acceso,<br/>con la chiave dell'utente" .-> AI["Fornitore AI<br/>scelto dall'utente"]
  PLAY["Google Play<br/>abbonamento"] <-. "solo app Android" .-> UI
```

| Parte | Scelta |
| --- | --- |
| Interfaccia | React 19 + TypeScript + Vite, icone `lucide-react`, font Inter e Source Serif 4 inclusi |
| Database | SQLite in WebAssembly (`sql.js`), in memoria; schema e migrazioni in `src/db/` |
| Salvataggio | Dopo ogni modifica il database è cifrato (AES-GCM 256, chiave dal PIN con PBKDF2-SHA256, 600.000 iterazioni) e salvato in IndexedDB |
| Importi | Sempre in **centesimi interi** |
| Versione web | PWA installabile, service worker per l'offline, GitHub Pages |
| Versione Android | Stessa app con [Capacitor](https://capacitorjs.com) 8: file nell'APK, condivisione e stampa native, notifiche locali, impronta |
| Abbonamento | `cordova-plugin-purchase`, prodotto `quadra_mensile` su Google Play, verifica sul dispositivo |

Differenze tra sito e Android: `src/platform/native.ts`. Differenze per iPhone: `src/platform/ios.ts` e `src/ui/IosShell.tsx`.

| Su Android (app) | Su iPhone (app dalla Home) |
| --- | --- |
| File in Download/Quadra | Pannello "Salva in File" (iCloud Drive o Sul mio iPhone) |
| Calendario .ics con "Apri con" | "Aggiungi al Calendario" |
| Notifiche delle scadenze | Avvisi del Calendario (iOS non permette notifiche programmate senza server) |
| Sblocco con impronta | Face ID / Touch ID da iOS 18 (passkey con PRF); prima solo PIN |
| "Condividi → Quadra" da altre app | Importa › scegli il file da File |
| Stampa nativa | Stampa di Safari |
| Abbonamento Google Play, pubblicità | Non presenti |

## 13. Struttura del codice

```text
src/
  ai/         aiuto AI facoltativo
  crypto/     cifratura (vault.ts), impronta, codice di recupero
  db/         schema SQLite e accesso al database (migrazioni in coda)
  domain/     logica: importi, date, regole, giroconti, report, budget, prestiti,
              investimenti, fisco, IVA, fatture, impresa e campo, scenari, dati di esempio (demo.ts)
  import/     lettura dei file, riconoscimento colonne, formati standard
  platform/   Android e iPhone: abbonamento, backup, notifiche, funzioni native
  storage/    IndexedDB
  ui/         schermate React
  version.ts  versione mostrata nell'app
tests/        test automatici della logica (Vitest) e file finti in tests/fixtures
public/       icone, manifest PWA, service worker, pagine legali
android/      progetto Android generato da Capacitor
scripts/      icone, prova su iPhone (iphone-check.mjs), screenshot del README (readme-shots.mjs)
docs/         roadmap e screenshot
.github/workflows/  pages.yml (sito), android.yml (APK), iphone.yml (prova WebKit)
```

## 14. Sviluppo in locale

Serve **Node.js 22**.

```bash
npm install
npm run dev           # sviluppo su http://localhost:5173
npm test              # test della logica (Vitest)
npm run typecheck     # controllo dei tipi
npm run build         # versione da pubblicare in dist/
npm run readme:shots  # rifà gli screenshot di questo README (serve la build e Playwright)
```

Per Android servono anche Android Studio (o l'SDK) e Java 21:

```bash
npm run android:sync   # build web + copia in android/
npx cap open android   # apre il progetto in Android Studio
npm run android:icons  # icone e schermate di avvio
npm run ios:icons      # icona e schermate di avvio per iPhone
```

## 15. Pubblicazione

| Cosa | Come |
| --- | --- |
| **Sito** | Ogni push su `main` esegue `.github/workflows/pages.yml` e pubblica `dist/` su GitHub Pages. |
| **APK di prova** | `android.yml` compila un APK debug a ogni modifica: da `main` nella pre-release `apk-di-prova` e nel ramo `apk`, da una PR nel ramo `apk-pr`. Chiave di prova fissa: l'APK si aggiorna senza disinstallare. |
| **Google Play** | Su `main`, con i segreti `QUADRA_KEYSTORE_BASE64` e collegati, il workflow produce anche il bundle firmato `.aab`. |

Prima di ogni pubblicazione: aumentare `APP_VERSION` in `src/version.ts`, far passare `npm test` e `npm run build`, rifare gli screenshot se l'interfaccia è cambiata.

> Cambiare indirizzo del sito **non sposta i dati** degli utenti (IndexedDB è legato all'indirizzo): prima serve un backup `.finbak` e il ripristino sul nuovo indirizzo.

## 16. Installazione sul telefono

**Android:** installare l'APK di prova (poi l'app da Google Play). In alternativa: aprire il sito con Chrome › menu ⋮ › "Installa app".

**iPhone e iPad:** aprire il sito con **Safari** › Condividi › "Aggiungi alla schermata Home". Aprire Quadra **dall'icona**: i dati creati in una scheda di Safari restano lì e non passano all'app dalla Home.

## 17. Regole per chi contribuisce

- **Mai dati reali nel repository**, neanche negli screenshot: né estratti conto, né saldi, PIN, nomi di fondi o persone. Solo valori di fantasia.
- **Nessun servizio esterno nuovo** senza aggiornare CSP, privacy policy e questo README.
- Importi sempre in centesimi; date in formato `YYYY-MM-DD`.
- Le modifiche allo schema si aggiungono **in coda** come migrazioni.
- Ogni nuova funzione deve funzionare **offline**.
- Testi dell'interfaccia in italiano semplice; le spiegazioni tecniche vanno dietro un "?".

## 18. Limiti noti e punti aperti

- Se si dimenticano PIN **e** codice di recupero, i dati non sono recuperabili (nessuno ne ha una copia).
- Niente sincronizzazione tra dispositivi: per spostare i dati si usa il backup `.finbak`.
- Non legge PDF né il vecchio formato Excel `.xls`.
- Le stime fiscali dipendono dalle regole dell'anno inserite nel codice e vanno verificate col commercialista.
- **Da decidere:** senza un budget mensile impostato, "Ti restano da spendere" mostra una cifra negativa (si vede nella prima schermata del [2](#2-cruscotto)). Proposta: nasconderla o mostrare un invito a impostare il budget.

## 19. Licenza

Software proprietario: vedi [LICENSE](LICENSE). Il codice è visibile ma non è concessa alcuna licenza d'uso, copia o modifica senza permesso scritto del titolare.
