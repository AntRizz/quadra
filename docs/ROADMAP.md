# Quadra · roadmap

Aggiornata al **17 dicembre 2026**. Stato: **1.15.0** in main (aspetto premium: icone, 5 schede, nuovo movimento veloce, grafico Flussi, vibrazioni e animazioni).

Legenda: ✅ fatto · 🔄 in corso · ⏭️ prossimo · 🗓️ in programma · 🧭 in parallelo

---

## 1. Cosa abbiamo fatto

| Versione | Data | Contenuto principale |
| --- | --- | --- |
| Fase 1a | 24/11/2026 | Conti, import CSV/XLSX con riconoscimento colonne, categorie e regole, giroconti, cruscotto, salvataggio cifrato e backup `.finbak` |
| Fasi 1b e 1c | 24/11/2026 | Mutui e prestiti con ammortamento, patrimonio netto, budget, salvadanai, scadenze con avvisi, previsione di cassa, calendario `.ics`, scheda Piano |
| 1.0 | 27/11/2026 | App Android con Capacitor, abbonamento `quadra_mensile` su Google Play, pagine legali, CSP, licenza proprietaria |
| 1.1 | 01/12/2026 | Affidabilità Android, regole fiscali per anno, dati di esempio, etichette, garanzie, APK di prova con chiave fissa |
| 1.2 | 01/12/2026 | Titoli con prezzo medio, patrimonio nel tempo, scontrino diviso, budget con riporto, FIRE, MT940 |
| AI facoltativa | 01/12/2026 | "Organizza con l'AI" all'import, spento di default, chiave dell'utente |
| Import reali | 02/12/2026 | Satispay, BancoPosta, Poste e BBVA leggono il saldo giusto |
| 1.3 | 02/12/2026 | Configurazione guidata, conti selezionabili, obiettivi con quota mensile, fondo pensione, scenari Monte Carlo e PAC, codice di recupero del PIN |
| 1.3.1 | 03/12/2026 | PR #10: conti minimal e raggruppati, "+" del calendario sul giorno scelto, conti come bottoni in Movimenti. PR #11: README, roadmap e PERT |
| 1.4 | 03/12/2026 | Guida introduttiva, tasto "Nascondi i saldi", esporta in PDF/Excel/CSV/JSON, unione dei doppioni tra spese a mano e import, correzioni: export CSV su Android (ora conferma dove salva) e notifiche delle scadenze (non chiedono più la sveglia esatta) |
| 1.4.1 | 03/12/2026 | Sblocco con impronta affidabile su Android: la finestra si apre solo con l'app davvero in primo piano, si riapre da sola se il sistema la chiude, una richiesta alla volta, il PIN resta sempre usabile, messaggi chiari (annullata, troppi tentativi) |
| 1.4.2 | 04/12/2026 | Saldo scritto nel conto come punto fermo: i movimenti importati con data precedente entrano nello storico e nei grafici senza cambiare il saldo di oggi, avviso prima dell'import, tasto per sistemare i conti già toccati |
| 1.5.0 | 04/12/2026 | Calendario per conto (con un conto acceso in alto: solo i suoi movimenti, scadenze e rate; nuovo movimento già su quel conto, cambiandolo si accende l'altro; con "Tutti" il conto si sceglie). Spesa condivisa: interruttore nel movimento, nome e quota di ogni persona (anche parti uguali), credito automatico, promemoria WhatsApp già scritto, "Ha pagato" con scelta del conto che scrive l'entrata e chiude il credito |
| 1.5.1 | 06/12/2026 | Cambia conto a un movimento già salvato: i conti sono bottoni che scorrono di lato come nel cruscotto (con saldo), nella scheda del movimento e nell'import, salvando si sposta (con parti dello scontrino e quote della spesa condivisa) e i due saldi si aggiornano; i movimenti importati più vecchi del saldo fissato restano solo nello storico; giroconti mai sullo stesso conto dell'altra metà |
| 1.5.2 | 08/12/2026 | Mese scritto a mano + estratto conto: unire un doppione (o eliminarlo) non sposta più il saldo fissato dal file della banca e "Annulla import" resta esatto; un movimento a mano già unito non fa più da doppione a un'altra riga (niente più spese vere cancellate per errore); un movimento a mano fa da doppione a una riga sola del file. Casella "Conta nella liquidità" per ogni conto: conti deposito e libretti fuori di default (restano nel patrimonio come "Conti deposito"), modificabile in ogni momento. Tabella dei movimenti senza la colonna Etichette |
| 1.5.3 | 09/12/2026 | Test "da estraneo" (robot che tocca ogni pulsante + prove a mano con dati inventati): rete di sicurezza contro la schermata bianca (una schermata in errore mostra Riprova / Torna al cruscotto, i dati restano), data vuota non più salvabile (appariva "NaN undefined"), salvataggio del movimento tutto-o-niente (niente doppioni se una parte fallisce), "Ti restano da spendere" senza entrate invita a impostare l'entrata del mese (modificabile anche dopo la configurazione), importi scritti male nella configurazione segnalati in rosso invece di diventare zero, file vuoti o Excel rotti con messaggio chiaro in italiano, saldo fissato più vecchio di uno già fissato spiegato, saldo vuoto nel nuovo conto = zero, backup dai dati di esempio senza errore |
| 1.6.0 | 09/12/2026 | Import più comodo e backup più sicuri: riepilogo prima di confermare l'import (righe nuove, già presenti, possibili doppioni, solo storico, saldo prima → dopo, calcolati provando l'import e annullandolo), "Unisci tutti i doppioni sicuri" con un tocco (solo quelli senza dubbi, gli altri restano da guardare), un movimento spostato di conto non ricompare reimportando il file del conto d'origine, password dei backup facoltativa (più forte del PIN di 6 cifre; ripristino con la password e scelta del PIN del telefono), errori dei pulsanti mai muti (anche sulla schermata del PIN). Collaudo da estraneo ripetuto con `scripts/robot.mjs` |
| 1.7.0 | 09/12/2026 | Banner pubblicitario pronto per Google Play: app Android gratuita con un banner AdMob in Panoramica e Conti, consenso GDPR (UMP) al primo banner e da Altro › Consenso per la pubblicità; niente più blocco a fine prova, l'abbonamento a 0,50 €/mese toglie la pubblicità (Altro › Quadra senza pubblicità). ID veri dalle variabili del repository solo nel bundle per Play; l'APK di prova resta con gli annunci di prova di Google. Privacy (punto 6) e termini aggiornati, guida `docs/pubblicita-admob.md` |
| 1.8.0 | 10/12/2026 | Preparazione al lancio su Google Play. App snellita (decisione di Anto del 10/12): **tolti** aiuto AI, scheda Impresa (fatture, IVA, tasse, finanza, campo, lavoro, commercialista, aiuti PAC, UMA, ambiti Casa/Impresa), Piano › Spesa, Piano › Insieme e Calcolatori (FIRE e PAC). Gli immobili con l'IMU restano in Conti. I dati già salvati restano nell'archivio e nei backup; la chiave API dell'AI viene cancellata. Inoltre: rapporto dell'errore da copiare o mandare con WhatsApp (nessun SDK di crash), richiesta di valutazione con la finestra di Google, schermata Novità, testo che segue la dimensione scelta nel telefono, immagini e testi per la scheda dello store (`docs/store/`, `npm run store:assets`), guida al lancio `docs/lancio-play.md`. Vedi [Parti tolte nella 1.8.0](#parti-tolte-nella-180) |
| 1.8.1 | 10/12/2026 | Correzione: attivare le notifiche su Android dava "LocalNotifications.then() is not implemented on android" (il plugin veniva restituito da una Promise e scambiato per una Promise). Test con un finto plugin che si comporta come quello vero. |
| 1.9.0 | 11/12/2026 | Liquidità di oggi al posto di "Ti restano da spendere": barra in proporzioni esatte tra parte libera (verde) e impegnata (rosso) dalle uscite pianificate da oggi a 1D/5D/1M/3M/6M/1Y (scadenze, rate di mutui e finanziamenti, F24, abbonamenti, canoni, addebiti ricorrenti stimati; senza doppioni con le rate). Abbonamenti a mano con data di rinnovo, collegati agli addebiti trovati dall'import, interruzione con ultimo pagamento e conguaglio. Nuova sezione Piano › Affitti e noleggi (casa, auto a lungo termine, altro: canone, spese, durata, rinnovo tacito, preavviso disdetta, cauzione, anticipo, km, riscatto). Migrazione v21 su `reminders`. |
| 1.10.0 | 12/12/2026 | Ogni voce pianificata si apre con un tocco (Piano › Scadenze, calendario, "Cosa c'è nel rosso"): rate dei finanziamenti, scadenze e F24 IMU mostrano il conto da cui escono i soldi e lo fanno cambiare per tutta la serie o solo per quella voce (tabella `plan_accounts`, migrazione v22). Movimenti: tolto "+ Nuovo" (resta il + fisso in basso), selezione con icona ✓ e pressione lunga sul movimento, pallini bianchi. Movimenti filtrati solo per conto, periodo (Tutto/1M/2M/3M/5M/1A) e categoria principale (tolti ricerca, mese, etichette, filtri salvati). Conto delle rate in cima alla scheda del finanziamento; + tondi al posto di "+ Aggiungi"/"+ Nuovo conto". Import recenti per mese, saldi a mano raggruppati. Cruscotto unico con torta entrate/spese/totale (periodi 1M…1A): **tolti** Statistiche (andamento, classifiche, report PDF del periodo) e i riquadri grafici (liquidità prevista, patrimonio nel tempo, ritmo, flussi, barre categorie); il report del periodo torna in Altro › Report del periodo, in PDF ed Excel; per recuperare gli altri: `src/ui/Stats.tsx`, `Report.tsx`, `Pace.tsx` nel commit b712524. Profili: Elimina questo profilo dalla schermata di accesso o da Altro › profilo › Modifica (solo se ce n'è più di uno, conferma con la password; cancella archivio, copia sul telefono, impronta e codice di recupero). |
| 1.11.0 | 13/12/2026 | Accesso con **nome utente e password** locali al posto del PIN (i profili vecchi entrano col PIN come password e ricevono un nome utente dal nome): password efficace suggerita, salvataggio e lettura nel gestore password del telefono (Credential Manager, `AccountPlugin.java`) o del browser, poi impronta. **Accedi con Google** senza registrazione: backup cifrato nello spazio nascosto di Google Drive (`drive.appdata`), automatico 30 s dopo l'ultima modifica e subito all'uscita, copia corrente + una al giorno per 7 giorni (`domain/driveFiles.ts`, `ui/driveSync.ts`); al ripristino Drive per primo. Notifiche: richiesta spiegata del permesso dopo la guida, pulsante per le impostazioni di Android se bloccate. Configurazione Google: `docs/google-drive.md` |
| 1.12.0 | 13/12/2026 | Fatta in una chat esterna e integrata qui (allineata con la PR #37, commit 400a552; il vecchio `LEGGIMI-MODIFICHE-CHAT.md` è nella cronologia): un solo Report in Altro (PDF ed Excel, periodi 1M…1A e Tutto, panoramica con patrimonio, liquidità e torte); conti nei loro colori e tolti dal Cruscotto; "Ogni quanto" con la barra comune in abbonamenti e affitti; "Fatto" sulle rate dei finanziamenti; domanda sui doppioni in Scadenze; movimenti in tabella con icone e riga di totale; pubblicità solo dopo la guida; barra di stato col tema; calendario Da incassare/Da pagare; Liquidità 1G…1A. Ripresa dalla 1.10: Elimina questo profilo anche dalla schermata di accesso. |
| 1.13.0 | 13/12/2026 | Abbinamento movimento ↔ abbonamento o scadenza con tolleranza (importo 3% o 1 €, data 10 giorni), nomi simili (`src/domain/matching.ts`) e scheda **Sono indeciso** (Sì impara l'esercente e aggiorna il prezzo, No non richiede più). Metodo di lavoro in [COME-LAVORIAMO.md](COME-LAVORIAMO.md) (issue con etichette e milestone, un ramo e una PR per richiesta, versione solo nel rilascio), [mappa dei moduli](MAPPA-MODULI.md), modelli di issue e di PR. |
| 1.15.0 | 17/12/2026 | Aspetto premium in 3 tappe (#54, #55, #56, PR #57): icone Lucide al posto delle emoji, segno meno tipografico e centesimi piccoli, righe con freccia al posto dei link; 5 schede (Importa in Movimenti), da fare sotto la liquidità, lista con icona della categoria, nuovo movimento con importo grande e categorie a riquadri; grafico Flussi del periodo (Sankey, `domain/flows.ts`); vibrazioni `@capacitor/haptics` con interruttore e animazioni brevi con riduci movimento. |
| 1.14.0 | 16/12/2026 | Giroconto rapido (due conti in alto + il +, ⇄ inverte) e icone dei conti centrate (#45); etichette sui giroconti su tutte e due le metà (#51); buoni pasto contati in buoni interi e welfare speso a voucher, conto a buoni anche per conti esistenti, migrazione v23 (#46); promemoria delle spese alle 14 e alle 22 (#48); guida introduttiva in 11 passi e prova automatica della guida (`robot solo-guida`); collaudo incrociato: i buoni pasto non si toccano con giroconti, cambio di verso, spostamento, saldo iniziale, allinea alla banca. |

## 2. Cosa stiamo facendo e cosa faremo

Ordine deciso con Anto il 03/12: **profili → imprese → pubblicità + spese condivise + privacy → spesa**. Le stime sono **indicative** (giorni di lavoro, ipotesi non verificata) e servono soprattutto a vedere le dipendenze.

| # | Attività | Stato | Dipende da | Stima PERT (o / m / p) | Tempo atteso |
| --- | --- | --- | --- | --- | --- |
| A | **Profili utente locali**: nome, colore, PIN o impronta, dati separati per profilo, selettore all'avvio, migrazione automatica dell'archivio esistente. **Nessuna raccolta dati** | ✅ online 03/12 (PR #15) | 1.3.1 | 2 / 3 / 5 | 3,2 |
| B | **Impresa**: icone minimal, spiegazioni dietro il "?", PAC e contributi attesi nel cash flow, libretto gasolio UMA | ✅ online 03/12 (PR #15) | A | 2 / 4 / 7 | 4,2 |
| C | **Pubblicità discreta** (banner solo nella versione gratuita Android, pronto ma spento finché non c'è l'account AdMob) e **Piano › Insieme**: spese condivise, collette, richieste con IBAN, QR EPC e PayPal.me, collegamento al movimento in banca, promemoria | ✅ online 03/12 (PR #15) | B | 3 / 5 / 9 | 5,3 |
| D | **Spesa e risparmio**: Piano › Spesa (lista, prezzi, abbinamento pagamenti) | ✅ online 03/12 (PR #15) | C | 1 / 2 / 4 | 2,2 |
| E | **Feedback via WhatsApp**: in Altro, testo + invia, si apre WhatsApp (o la condivisione) e si sceglie a chi mandarlo; nessun server. Sostituisce per ora il bot Telegram | ✅ 03/12 | D | 0,5 / 1 / 2 | 1,1 |
| K | **iPhone come Android**: app dalla Home di Safari con stessa icona, avvio, schermate e temi; "Salva in File" per backup e CSV, scadenze nel Calendario al posto delle notifiche, Face ID da iOS 18, prova WebKit in CI | ✅ 03/12 | E | 1 / 2 / 3 | 2,0 |
| L | **Richieste dei tester 03/12**: guida introduttiva, nascondi saldi, esportazione PDF/Excel/CSV/JSON, doppioni manuale/import, correzione export CSV e notifiche | ✅ 1.4 | K | 1 / 2 / 3 | 2,0 |
| F | **Repo privato e Cloudflare Pages** (PR #12) | ⏸️ in pausa | — | 0,5 / 1 / 2 | 1,1 |
| G | **Conformità Play Store e privacy**: privacy policy, scheda "Sicurezza dei dati", consenso pubblicità (UMP), dati legali del venditore | 🔄 1.8.0: lato app pronto, restano dati del venditore e Console (docs/lancio-play.md) | C, E | 1 / 2 / 4 | 2,2 |
| H | **Vendita**: scelta del prezzo, account sviluppatore Play, verifica identità, commercialista | 🧭 | — | 2 / 5 / 10 | 5,3 |
| I | **Test chiuso** su Google Play (per i nuovi account personali: 12 tester per 14 giorni) | 🗓️ | C, H | 14 / 14 / 18 | 14,7 |
| J | **Pubblicazione** su Google Play (versione 2.0) | 🗓️ | D, E, G, I | 1 / 2 / 7 | 2,7 |

Legenda aggiuntiva: ⏸️ in pausa per scelta di Anto.

Tempo atteso PERT: `te = (o + 4m + p) / 6`, con o = ottimistico, m = più probabile, p = pessimistico.

**Percorso critico:** A → B → C → I → J, circa **30 giorni di lavoro**. Il test chiuso (14 giorni fissi di Google) è il collo di bottiglia: conviene avviarlo appena C è pronta e intanto chiudere D, E e G.

## 3. Diagramma PERT

```mermaid
flowchart LR
  classDef done fill:#d9ead3,stroke:#38761d,color:#1b3d0f
  classDef doing fill:#fff2cc,stroke:#bf9000,color:#4d3a00
  classDef todo fill:#f3f3f3,stroke:#888888,color:#222222
  classDef parallel fill:#dfe7f5,stroke:#3d5a99,color:#1a2a4d
  classDef paused fill:#eeeeee,stroke:#999999,color:#666666,stroke-dasharray:4 3
  classDef critical stroke:#c15f3c,stroke-width:3px

  V131["✅ 1.3.1 online<br/>03/12"]:::done
  A["✅ A · Profili locali<br/>nessun dato raccolto"]:::done
  B["✅ B · Impresa"]:::done
  C["✅ C · Pubblicità spenta<br/>e spese condivise"]:::done
  D["✅ D · Spesa e risparmio"]:::done
  E["✅ E · Feedback<br/>via WhatsApp"]:::done
  F["⏸️ F · Repo privato<br/>Cloudflare Pages<br/>in pausa"]:::paused
  G["🧭 G · Conformità Play<br/>e privacy<br/>te 2,2"]:::parallel
  H["🧭 H · Vendita<br/>prezzo, account Play,<br/>commercialista<br/>te 5,3"]:::parallel
  I["🗓️ I · Test chiuso Play<br/>12 tester × 14 giorni<br/>te 14,7"]:::todo
  J["🗓️ J · Pubblicazione<br/>Google Play 2.0<br/>te 2,7"]:::todo

  V131 --> A --> B --> C --> D --> E
  V131 -.-> F
  V131 --> H
  C --> G
  E --> G
  C --> I
  H --> I
  I --> J
  D --> J
  E --> J
  G --> J

  class A,P,B,C,I,J critical
```

I riquadri con il bordo terracotta sono il **percorso critico**: un ritardo lì sposta la data di pubblicazione.

## 4. Flusso di lavoro per ogni funzione

Dal 13/12 il metodo completo (issue, etichette, lavori in parallelo, chi decide cosa, definizione di "fatto") è in [COME-LAVORIAMO.md](COME-LAVORIAMO.md).

```mermaid
flowchart TD
  R["Richiesta di Anto"] --> I["Issue su GitHub<br/>etichette e milestone"]
  I --> P["Proposta o piano<br/>(per le richieste grandi)"]
  P --> K["Codice su un ramo e test<br/>solo dati di fantasia"]
  K --> PR["Pull request<br/>APK di prova nel ramo apk-pr"]
  PR --> T["Anto prova sito e APK"]
  T -- "modifiche" --> K
  T -- "ok" --> M["Unione in main"]
  M --> S["Sito aggiornato<br/>GitHub Pages"]
  M --> APK["APK di prova<br/>pre-release apk-di-prova"]
  M -. "con le chiavi di firma" .-> AAB["Bundle firmato<br/>per Google Play"]
```

## 5. Dettaglio delle prossime attività

### A · Profili utente locali
All'apertura si crea un profilo: nome, avatar, PIN o impronta. Il profilo resta **solo sul telefono**: niente email, niente server, nessun dato raccolto. Ogni profilo ha conti e dati separati; più profili sullo stesso telefono con un selettore all'avvio; il backup `.finbak` include il profilo. L'archivio già esistente passa in automatico nel primo profilo. Va prima delle imprese perché tocca la base (cassaforte, sessione, backup).

### B · Impresa
Rivedere fatture, IVA, tasse stimate, finanza, campo e lavoro; completare ciò che manca per un'impresa agricola (coltivatore diretto, IAP) e per una partita IVA semplice. Le tasse restano **stime**, con un avviso chiaro.

### C · Pubblicità discreta e spese condivise
- **Pubblicità:** solo nell'app Android gratuita, un banner in fondo ad alcune schermate (mai su PIN, configurazione, import, inserimento, backup), niente pubblicità a schermo intero. L'abbonamento la toglie. Nessuna pubblicità sul sito. Accesa dalla 1.7.0: annunci di prova di Google finché non ci sono gli ID veri dell'account AdMob (guida `docs/pubblicita-admob.md`).
- **Spese condivise:** gruppi con divisione uguale, per importi, percentuali o quote; collette; richieste di denaro (IBAN, QR EPC, PayPal.me); chi deve cosa a chi. Senza server: i gruppi si condividono con un file.
- **Spesa condivisa dal movimento (1.5.0):** interruttore "Spesa condivisa" in ogni nuovo movimento o spesa già salvata; ogni persona diventa un credito in Prestiti tra persone, con promemoria WhatsApp e "Ha pagato" che chiede il conto e chiude il credito. Riusa i prestiti tra persone (nessuna tabella nuova).

### D · Spesa e risparmio
Lista della spesa e controllo dei costi per aiutare a risparmiare, collegati ai movimenti importati. La base (Piano › Spesa: lista, prezzi segnati, abbinamento del pagamento) è già scritta e testata in una PR in bozza; prima dell'unione va allineata a main.

### E · Feedback via WhatsApp
In **Altro › Manda un feedback** il tester scrive il testo e preme il pulsante invia: si apre WhatsApp (link `wa.me` senza numero) e sceglie lui la chat, per esempio quella di Anto. "Usa un'altra app" apre la condivisione del sistema (o copia il testo).
- Nessun server, nessun numero fisso nell'app, nessun invio automatico; nessuna modifica alla CSP (è una navigazione, non una connessione).
- In fondo al messaggio vanno solo versione dell'app, modello del telefono e misure dello schermo. **Nessun dato finanziario.**
- Il bot Telegram con relay Cloudflare Worker resta un'idea per dopo, se servirà raccogliere i feedback in un posto solo.

### F · Repo privato e hosting (in pausa)
GitHub Pages gratuito funziona solo con repo pubblici. La PR #12 prepara il sito su Cloudflare Pages e la guida per rendere privato il repository: è **in pausa per scelta di Anto** e non va unita finché non si decide. Nel frattempo il repo resta pubblico con licenza proprietaria e il sito resta su GitHub Pages. Cambiare indirizzo **non sposta i dati**: prima serve un backup `.finbak` e il ripristino.

### G · Conformità Play Store e privacy
Privacy policy aggiornata (pubblicità, feedback), scheda "Sicurezza dei dati" di Play coerente con l'SDK pubblicitario, consenso GDPR con UMP, dati del venditore (DSA) e pagina pubblica della privacy raggiungibile da Play.

### H · Vendita
Deciso con Anto il 09/12: **gratis con pubblicità**, abbonamento **0,50 €/mese** per toglierla. Restano da fare: account sviluppatore Google Play, verifica identità, inquadramento fiscale con il commercialista.

## 6. Punti aperti

1. **Prezzo:** deciso il 09/12, gratis con banner e `quadra_mensile` a 0,50 €/mese senza pubblicità. Resta da creare l'account AdMob e l'abbonamento nel Play Console.
2. **Pubblicità e "nessun dato raccolto":** i dati finanziari restano sul telefono, ma l'SDK pubblicitario raccoglie l'ID pubblicitario del dispositivo. Privacy policy precisata nella 1.7.0 (punto 6); la scheda "Sicurezza dei dati" di Play va compilata come in `docs/pubblicita-admob.md`.
3. **Feedback:** oggi via WhatsApp; va citato nella privacy policy (il testo lo manda l'utente, con le regole di WhatsApp).
4. **Email di assistenza** e dati legali del venditore per privacy policy, termini e Play Console.
5. **Repo privato o pubblico** e hosting del sito: PR #12 pronta ma in pausa (vedi F).

## Parti tolte nella 1.8.0

Il 10/12/2026 Anto ha deciso di togliere dal primo rilascio su Google Play alcune parti, da riprendere più avanti con gli sviluppi futuri. Il codice non è perso: è nella cronologia di git.

**Commit da cui recuperarle:** `1a07780` (main con la 1.7.0, ultimo stato con tutte le parti).

| Parte | File principali in `1a07780` |
| --- | --- |
| Aiuto AI facoltativo | `src/ai/engine.ts`, `src/ai/providers.ts`, `src/ui/AiOrganize.tsx`, `tests/ai.test.ts`; dipendenza `@anthropic-ai/sdk`; domini AI in `connect-src` di `index.html`; punto 3-bis di `public/privacy.html` |
| Impresa | `src/ui/BusinessPage.tsx`, `Business.tsx`, `Fisco.tsx` (IVA, scontrini; gli immobili ora sono in `Properties.tsx`), `Finance.tsx`, `Work.tsx`, `Campaign.tsx`, `Accountant.tsx`, `Aids.tsx`, `Ambiti.tsx`; `src/domain/tax.ts`, `invoices.ts`, `fatturapa.ts`, `finance.ts`, `work.ts`, `campaign.ts`, `accountant.ts`, `aids.ts`, `uma.ts`; i test omonimi in `tests/` |
| Piano › Spesa | `src/ui/Grocery.tsx`, `src/domain/grocery.ts`, `tests/grocery.test.ts` |
| Piano › Insieme | `src/ui/Groups.tsx`, `src/domain/groups.ts`, `tests/groups*.test.ts`; dipendenza `qrcode-generator` |
| Calcolatori | `src/ui/Calculators.tsx`, `src/domain/fire.ts` |

Restano nel codice, perché servono ai dati già salvati: `src/domain/business.ts` (profilo e categorie d'impresa, usati da una migrazione), `src/domain/ambiti.ts` (calcoli per ambito usati dalle statistiche), lo schema del database (tabelle di fatture, lavori, gruppi) e la colonna `scope` di conti, categorie e finanziamenti.

Per recuperare una parte: `git checkout 1a07780 -- <file>` e poi ricollegare gli import (Plan.tsx, App.tsx, More.tsx, Import.tsx, Transactions.tsx, planRepo.ts) guardando il diff della PR della 1.8.0.

