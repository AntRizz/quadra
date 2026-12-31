# Quadra 1.15 · il documento completo

Tutto quello che fa l'app, in un posto solo: la prima parte serve a **presentarla**, la seconda a **provarla e correggerla**.
Le schermate sono della versione 1.15.0 con i **dati di esempio** dell'app (famiglia inventata "Mario Rossi"), mai dati reali.

| | |
| --- | --- |
| Versione | **1.15.0** (`src/version.ts`) |
| Come lavoriamo | [COME-LAVORIAMO.md](COME-LAVORIAMO.md): richieste, issue, rami e PR, chi decide cosa |
| Mappa dei moduli | [MAPPA-MODULI.md](MAPPA-MODULI.md): cosa tocca cosa, rischio, test |
| Sito (PWA, anche iPhone) | https://antrizz.github.io/quadra/ |
| App Android | APK di prova nella pre-release `apk-di-prova` di GitHub; Google Play in preparazione ([lancio-play.md](lancio-play.md)) |
| Codice | repository `AntRizz/quadra`, ramo `main` |
| Rifare le immagini | `npm run build && npm run doc:shots` (file in `docs/img/`) |

---

## Indice

**Parte A · Presentazione**

1. [In una frase](#1-in-una-frase)
2. [Accesso e primo avvio](#2-accesso-e-primo-avvio)
3. [Cruscotto](#3-cruscotto)
4. [Movimenti](#4-movimenti)
5. [Importa](#5-importa)
6. [Conti, prestiti, obiettivi, patrimonio](#6-conti-prestiti-obiettivi-patrimonio)
7. [Piano](#7-piano)
8. [Altro: report, backup, categorie, regole, aspetto, assistenza](#8-altro)
9. [Privacy e sicurezza](#9-privacy-e-sicurezza)
10. [Android, sito e iPhone](#10-android-sito-e-iphone)
11. [Modello di business](#11-modello-di-business)

**Parte B · Test e debug**

12. [Architettura in breve](#12-architettura-in-breve)
13. [Dove sta ogni cosa nel codice](#13-dove-sta-ogni-cosa-nel-codice)
14. [Flussi principali, passo per passo](#14-flussi-principali-passo-per-passo)
15. [Comandi: sviluppo, test, robot, immagini](#15-comandi)
16. [Pubblicazione: sito, APK, Play](#16-pubblicazione)
17. [Problemi noti e trappole](#17-problemi-noti-e-trappole)
18. [Cose in attesa](#18-cose-in-attesa)
19. [Lista di prova manuale (prima di ogni rilascio)](#19-lista-di-prova-manuale)

Documenti collegati: [Mappa dei moduli](MAPPA-MODULI.md) · [Come lavoriamo](COME-LAVORIAMO.md) · [Roadmap](ROADMAP.md)

---

# Parte A · Presentazione

## 1. In una frase

**Quadra tiene i conti di casa e della famiglia senza mandare i dati a nessuno.** Si importano gli estratti conto della banca (CSV, Excel, CAMT, OFX, QIF, MT940); Quadra li categorizza da sola, mostra quanto è davvero libero oggi, ricorda scadenze, rate e abbonamenti e produce un report PDF/Excel. Tutto resta sul telefono, cifrato con la password dell'utente. Funziona offline.

Punti di forza da dire a chi la prova:

- **Nessun account, nessun server, nessuna banca collegata.** I dati non escono dal telefono (tranne il backup su Google Drive, se l'utente lo sceglie, e già cifrato).
- **Liquidità libera di oggi**: non il saldo, ma quanto resta dopo le uscite già impegnate (rate, scadenze, F24, abbonamenti, canoni) fino alla data scelta.
- **Pensata per l'Italia**: formati delle banche italiane, Satispay, BancoPosta, IMU con F24, buoni pasto e welfare, fondo pensione.
- **Semplice**: sei schede, periodi uguali ovunque (1M, 2M, 3M, 5M, 1A), un + sempre in basso per aggiungere un movimento.

## 2. Accesso e primo avvio

<p><img src="img/00-accesso.jpg" width="240"> <img src="img/01-guida.jpg" width="240"></p>

- **Profilo locale**: nome, nome utente, colore e **password** (dalla 1.11, al posto del PIN). Il pulsante "Suggerisci una password efficace" la genera; si può salvare nel gestore password del telefono.
- Poi si entra con **impronta/volto** o "Usa la password salvata". Dopo 5 minuti senza uso l'app si blocca da sola.
- **Codice di recupero**: se si dimentica la password se ne sceglie una nuova senza perdere i dati.
- **Più profili** sullo stesso telefono (ognuno col suo archivio cifrato). Un profilo si elimina dalla schermata d'accesso ("Elimina questo profilo") o da Altro › profilo › Modifica, con la sua password; l'ultimo non si può eliminare.
- **Ripristina da un backup**: file `.finbak` o, se collegato, Google Drive (proposto per primo).
- **"Prima dai un'occhiata con dati di esempio"**: apre una famiglia inventata, non salva nulla. È la modalità usata per tutte le immagini di questo documento.
- Alla prima apertura: **configurazione guidata** dei conti (banche e app italiane in elenco, saldi in una schermata), poi la **guida introduttiva** in 10 passi (saltabile, si rivede da Altro): cruscotto, il +, buoni pasto e welfare, promemoria delle spese, scelta dei conti e giroconto rapido con etichette, movimenti (con Importa), conti, piano, occhio, backup, Altro. Le **Novità della versione** compaiono una volta dopo ogni aggiornamento.

## 3. Cruscotto

<p><img src="img/02-cruscotto.jpg" width="240"> <img src="img/03-cruscotto-torta.jpg" width="240"> <img src="img/28-flussi.jpg" width="240"> <img src="img/24-cruscotto-notte.jpg" width="240"></p>

- **Conti in alto** (bottoni che scorrono): "Tutti" o solo quelli scelti; ogni cifra della pagina si ricalcola sui conti selezionati.
- **Da fare** (1.15): sotto la prima scheda, righe compatte con icona e freccia: movimenti da categorizzare, backup vecchio, codice di recupero da salvare.
- **Liquidità di oggi**: soldi spendibili subito (esclusi conti deposito, investimenti e previdenza). Barra in proporzioni esatte: **verde = libera**, **rosso = impegnata** dalle uscite pianificate fino a 1G, 5G, 1M, 3M, 6M o 1A. Se gli impegni superano la liquidità la barra è tutta rossa e dice di quanto. "Cosa c'è nel rosso" elenca le voci (ognuna si apre e si può assegnare a un conto).
- Righe con la freccia dentro la scheda: **addebiti che si ripetono** da confermare negli Abbonamenti e "Cosa c'è nel rosso". Il numero grande ha i centesimi piccoli e scorre al nuovo valore quando cambi conti.
- **Entrate e spese**: torta con Spese / Entrate / Totale per 1M, 2M, 3M, 5M, 1A. Tocca una fetta per vedere le voci.
- **Un colore per gruppo**: casa blu, alimentari terracotta, trasporti verde acqua… lo stesso in torta, flussi, lista dei movimenti, riquadri e report PDF (`domain/groupColors.ts`). Un gruppo creato da te ne riceve uno fisso.
- **Flussi del periodo** (1.15; stesso periodo della torta): grafico a nastri (Sankey) sul modello dei bilanci di famiglia. A sinistra le entrate per gruppo con la cifra, al centro "Entrate nette X €/mese", a destra ogni gruppo di spese e ogni accantonamento con € e % accanto al nodo, raccolti nella parentesi **Risparmio** (giroconti verso conti deposito, investimenti o fondi, o con etichetta Deposito, Conto deposito, Piano d'accumulo), e "Resta sui conti". Cifre in media al mese sul periodo (1M…1A). Se esce più di quanto entra, la differenza arriva "Dal saldo dei conti". Tocchi un nastro per evidenziarlo.
- Riquadri attivabili e da riordinare (Personalizza la panoramica): avvisi, patrimonio, obiettivi, previsioni, flussi.
- Pulsanti in alto solo icone (backup con il pallino, blocca, occhio, tema).
- Tema **chiaro** (crema e terracotta) o **scuro** (luna in alto o Altro › Aspetto); occhio "Nascondi" per coprire le cifre in pubblico.

## 4. Movimenti

<p><img src="img/04-movimenti-lista.jpg" width="240"> <img src="img/06-movimenti-tabella.jpg" width="240"> <img src="img/07-movimenti-calendario.jpg" width="240"></p>
<p><img src="img/05-movimento-aperto.jpg" width="240"> <img src="img/08-nuovo-movimento.jpg" width="240"> <img src="img/25-giroconto-rapido.jpg" width="240"></p>

- In alto a destra **Importa** e le tre viste, a icone. **Seleziona** sta accanto alla prima data della lista.
- Tre viste: **Lista** (icona della categoria a sinistra, nel colore del suo gruppo, categoria e conto in una riga, extra come buoni, etichette, garanzia sotto in piccolo), **Tabella** (data in numeri, icona della categoria, conto nel suo colore, riga del totale), **Calendario** del mese con entrate, uscite, scadenze e rate.
- Le uscite normali sono nel colore del testo e le entrate in verde: il **rosso** resta per i problemi (saldo sotto zero, scadenze passate, budget superato).
- Filtri semplici: conto (nel suo colore), poi una riga sola con il periodo (tutto, ultimo mese… ultimo anno) e i bollini delle categorie principali; "Da categorizzare (n)".
- **Ricerca**: la lente all'inizio della riga dei filtri apre il campo; cerca in descrizione, note, categoria ed etichette, senza badare a maiuscole e accenti, con più parole in qualsiasi ordine. Un numero vale anche come importo («42» trova da 42,00 a 42,99, «42,50» solo quello). Si somma a conto, periodo e categoria; la ✕ la chiude. In Lista e Tabella, non nel Calendario.
- **Selezione multipla**: pressione lunga su un movimento (o Seleziona), poi tocchi; azioni su tutti insieme (categoria, conto, eliminazione).
- **Dettaglio del movimento**: cambia conto con i bottoni, importo, data, categoria con "Usa sempre questa categoria per…" (crea una regola), **spesa condivisa** (ho pagato anche per altri → crediti verso le persone), etichette, garanzia (24 mesi o data), note, scontrino diviso su più categorie, foto dello scontrino.
- **+ in basso** (fisso nella barra, la parola sotto dice cosa fa: Movimento in Cruscotto, Movimenti e Altro, Giroconto con due conti scelti, Conto in Conti, Scadenza / Abbonamento / Affitto / Budget in Piano, File nell'import): nuovo movimento a mano (parte dal conto scelto se ce n'è uno solo). Dalla 1.15: Uscita/Entrata e **importo grande** in alto, conto, descrizione, le **8 categorie più usate a riquadri** (le altre nel pannello sotto), data; etichette, garanzia, note e scontrino in **Altri dettagli** (chiuso se vuoto).
- **Giroconto rapido**: tocchi due conti nella striscia in alto (prima quello da cui escono i soldi, poi quello dove entrano), poi il **+**: si apre il giroconto dal primo al secondo, con importo, data e il bottone ⇄ per invertire. Crea un'uscita e un'entrata collegate, che non contano né come spesa né come entrata. Solo tra conti della stessa valuta; "No, è una spesa o un'entrata" apre il movimento normale. Le **etichette** (proposte: Giroconto, Deposito, Conto deposito, Piano d'accumulo, più le tue) vanno su tutte e due le metà, anche quando le cambi dopo da una delle due. Con un conto di **buoni pasto** il giroconto non si fa (i buoni si contano a pezzi, non in euro): si usano «Spendo buoni» e «Mi arrivano buoni».
- **Movimenti a buoni** (1.14): se il conto scelto è di buoni pasto il + chiede **quanti buoni** (− / +, mai più di quelli in mano) e dove; se è welfare, il credito ricevuto in € o i voucher usati (taglio × quantità). Categoria ed etichetta si mettono da sole. Nell'elenco hanno l'icona del buono (es. «3 da 8 €»). Importo, verso (Uscita/Entrata) e conto di un movimento a buoni non si cambiano: si elimina e si rifà.

<p><img src="img/26-spesa-buoni.jpg" width="240"></p>

## 5. Importa

Si apre dal pulsante **Importa** in alto in Movimenti (dalla 1.15 la barra in basso ha 5 schede: Cruscotto, Movimenti, Conti, Piano, Altro); "‹ Movimenti" per tornare.

<p><img src="img/09-importa.jpg" width="240"></p>

1. **File della banca**: uno o più file insieme, uno per conto; si importano in fila, un tocco ciascuno. CSV (UTF-8 o Windows-1252, separatore riconosciuto), Excel `.xlsx`, CAMT.053, OFX/QFX, QIF, MT940. Su Android anche "Condividi → Quadra" da un'altra app.
2. **Conto**: riconosciuto dal file (movimenti già importati, colonne, nome del file o della banca). Se non è chiaro lo chiede; si può sempre cambiare senza riscegliere il file.
3. **Prima di confermare**: saldo prima e dopo, movimenti nuovi, voci unite e voci a mano che verranno tolte (con l'elenco). Colonne e movimenti letti sono richiusi, si aprono da soli solo se qualcosa non torna. Se il file non dice il saldo si può scrivere quello che si vede in banca.
4. **Fatto**: saldo del conto, nuovi e già presenti, giroconti riconosciuti, movimenti più vecchi del "saldo fissato" messi solo nello storico, scadenze e abbonamenti riconosciuti come pagati. **Annulla l'import** rimette tutto com'era.
   - **Comanda la banca**: nel periodo del file, le voci scritte a mano su quel conto che la banca non ha vanno via (scelta accesa, si può spegnere). Si vedono in «Tolte N voci», con **Rimetti**: una voce rimessa non viene più tolta. Restano: gli altri conti (contanti compresi), le voci degli ultimi 5 giorni del file (le controlla l'import dopo), quelle collegate a giroconti, rate, prestiti, scontrini o spese divise. Con un elenco di soli bonifici la scelta parte spenta.
   - **Li avevi già scritti**: le spese scritte a mano e ritrovate nel file si uniscono da sole, anche con importo arrotondato (434 e 433,40 €), una voce a mano pari a più addebiti dello stesso negozio, o un addebito diviso a mano in più voci. Restano categoria, note ed etichette scritte a mano, con importo e data della banca. Ogni unione si annulla da qui o da Import recenti › Vedi cosa ho unito o tolto; annullare l'import le annulla tutte.
   - **Forse l'hai già scritto**: se l'abbinamento non è chiaro l'app chiede (Sì, è la stessa / No, sono diverse), qui e in Movimenti.
5. **Sono indeciso** (1.13): se un movimento potrebbe essere un abbonamento o una scadenza ma l'app non è sicura, lo chiede ("È l'abbonamento X?" Sì / No). Le stesse domande restano in Piano e negli avvisi finché non rispondi.

**Buoni pasto Satispay**: se il file ha la colonna «Meal Vouchers» / «Buoni pasto», la parte pagata in buoni si scala da sola dal conto dei buoni (scelto nell'anteprima e ricordato, oppure «Non scalarli»), a buoni interi e prima quelli col valore vecchio; gli euro restano sul conto Satispay. Non conta due volte i pagamenti già segnati a mano (stesso importo, entro 5 giorni) o già importati, né quelli fino al giorno in cui i buoni sono stati contati. Se i buoni non bastano o l'importo non è fatto di buoni interi lo dice e non scala quella riga: sistemato il conto, si reimporta lo stesso file. «Annulla» restituisce anche i buoni.

Provati: Revolut, Satispay, BancoPosta/Postepay, BBVA, PayPal, Scalable Capital, banche tradizionali. Non legge PDF né `.xls` vecchio.
**Import recenti** raggruppati per mese (si annullano); i saldi scritti a mano sono in fondo.

## 6. Conti, prestiti, obiettivi, patrimonio

<p><img src="img/10-conti.jpg" width="240"> <img src="img/11-conti-prestiti.jpg" width="240"> <img src="img/27-conto-buoni.jpg" width="240"></p>

- **Totale sui conti** con barra divisa per conto nei loro colori; gruppi: Da spendere, Buoni e welfare, Risparmi e investimenti, Previdenza.
- Tipi di conto: conto, carta, prepagata, app di pagamento, contanti, buoni pasto/welfare, risparmio, investimenti, previdenza. Flag "Conta nella liquidità". Valute EUR, USD, GBP, CHF.
- **Conti a buoni** (1.14): **buoni pasto** contati in buoni interi (nell'elenco «55 buoni»), con il valore del buono che può cambiare: quelli già in mano tengono il vecchio valore e si spendono per primi. **Welfare**: credito in €, speso a voucher di taglio variabile. Il saldo in € resta sempre buoni × valore, quindi saldi, patrimonio e report non cambiano; i buoni non contano nella liquidità. Un conto che esiste già passa a buoni da «Gestisci a buoni» nella sua scheda (propone saldo ÷ valore e corregge l'avanzo); «Ricontali o torna in euro» per rifare il conto. Su un conto di buoni pasto il saldo iniziale e «Allinea al saldo della banca» non si toccano a mano.
- **Investimenti e portafoglio titoli**: versato, valore a prezzi aggiornati, plus/minus latente, realizzato, dividendi e cedole, ripartizione; scenari Monte Carlo/PAC.
- **Fondo pensione**: posizione dal rendiconto annuale.
- **Mutui e prestiti**: piano di ammortamento (francese o italiano, varie frequenze), conto da cui escono le rate, rimborso anticipato con effetto su rata o durata.
- **Obiettivi** con quota mensile e "± Versa"; **Immobili e IMU** con F24 nel piano; **Persone**: prestiti tra persone e chi deve cosa a chi.

## 7. Piano

<p><img src="img/12-piano-scadenze.jpg" width="240"> <img src="img/13-voce-pianificata.jpg" width="240"> <img src="img/14-abbonamenti.jpg" width="240"></p>
<p><img src="img/15-affitti.jpg" width="240"> <img src="img/16-budget.jpg" width="240"> <img src="img/17-previsione.jpg" width="240"></p>

- **Scadenze**: promemoria ricorrenti, rate di mutui e prestiti, F24 IMU, raggruppati per mese, ognuna con la sua icona e la spunta tonda "Fatto" (anche sulle rate, annullabile); **Calendario** le esporta (`.ics`). Ogni voce si apre: **da quale conto escono i soldi**, per tutte le volte o solo questa; segna come pagata, scegliendo giorno e conto del pagamento; modifica importo, data e ripetizione. Una rata passata e non segnata resta "scaduta" per 35 giorni, poi si dà per addebitata; il debito residuo scende solo con le rate pagate.
- **Abbonamenti**: riconosciuti dai movimenti (stesso esercente, importo simile) o aggiunti a mano con data di rinnovo; segnala aumenti e diminuzioni; totale al mese e all'anno.
- **Abbinamento all'import** (1.13): importo entro il 3% o 1 € (22 € scritti, 21,97 € addebitati), data entro 10 giorni, nome simile anche se non identico ("ESEMPIO* SUBSCRIPTION" ↔ "Esempio", lettere scambiate, parole attaccate). Un abbonamento si abbina da solo solo se anche il nome somiglia; una bolletta anche con nome diverso se è l'unico candidato (fra più candidati vince l'addebito diretto SDD/RID). Il resto plausibile (prezzo cambiato fino al 25%, data fino a 20 giorni, più candidati) diventa una domanda **Sono indeciso**: con Sì l'app impara l'esercente e aggiorna il prezzo dell'abbonamento, con No non lo richiede più.
- **Affitti e noleggi**: canone, durata, rinnovo tacito, preavviso di disdetta (con avviso), cauzione, km inclusi, riscatto. Dopo il salvataggio chiede se la stessa spesa era già tra le Scadenze (niente doppioni).
- **Budget** per categoria con riporto dai mesi prima e previsione a fine mese.
- **Previsione**: grafico con l'importo di oggi e quello finale, e liquidità prevista mese per mese per 12 mesi, dalle sole voci note.
- **Notifiche** delle scadenze (Android) programmate sul telefono, senza server.
- **Promemoria delle spese** (1.14, Android): alle 14 e alle 22 «Ciao! Hai fatto qualche spesa oggi? Segnala su Quadra». Salta la fascia se hai già segnato un movimento (alle 14 da mezzanotte, alle 22 dalle 14); toccandolo si apre il nuovo movimento. Acceso di base, si spegne da Altro › Backup, password e impronta › Promemoria delle spese. Su iPhone: due eventi giornalieri nel Calendario (`.ics`).

## 8. Altro

<p><img src="img/18-altro.jpg" width="240"> <img src="img/19-report.jpg" width="240"> <img src="img/20-backup.jpg" width="240"></p>
<p><img src="img/21-categorie.jpg" width="240"> <img src="img/22-regole.jpg" width="240"> <img src="img/23-feedback.jpg" width="240"></p>

- **Profilo**: nome, colore, modifica, eliminazione.
- **Report (PDF ed Excel)**: periodi 1M, 2M, 3M, 5M, 1A, Tutto, sui conti scelti. Il PDF apre con la panoramica (patrimonio, liquidità libera/impegnata, torte "Dove vanno i soldi" e "Da dove arrivano", conti nei loro colori) e prosegue con tutte le tabelle; l'Excel ha gli stessi fogli.
- **Backup, password e impronta**: backup cifrato `.finbak` (scarica/condividi), copia dei dati non cifrata in CSV e JSON, cambia password, blocca ora, password dei backup, codice di recupero, sblocco con impronta, notifiche delle scadenze, promemoria delle spese, **Google Drive**.
- **Privacy e note legali**; **Consenso per la pubblicità** (solo Android con banner).
- **Quadra senza pubblicità**: abbonamento 0,50 €/mese (solo Android).
- **Categorie** (gruppi e voci: tocchi una voce per rinominarla o eliminarla) e **Regole automatiche** (descrizione contiene/inizia/uguale → categoria; "Applica ai movimenti senza categoria").
- **Aspetto**: Chiaro / Scuro; nell'app Android anche **Vibrazioni al tocco** (selezione, salvato, avviso; acceso di base). **Assistenza**: guida introduttiva, novità della versione, **feedback via WhatsApp** (solo il testo scritto più versione e modello del telefono), segnala un problema.

## 9. Privacy e sicurezza

- Archivio = database SQLite cifrato con **AES-GCM 256**, chiave derivata dalla password (**PBKDF2-SHA256, 600.000 iterazioni**), salvato in IndexedDB dopo ogni modifica.
- **Content Security Policy** in `index.html`: il browser blocca connessioni a siti non previsti (unica eccezione: `www.googleapis.com` e `accounts.google.com/gsi/` per l'accesso Google e Drive; il banner AdMob è nativo Android, fuori dalla pagina).
- Font inclusi nell'app, nessuna chiamata a Google Fonts. Niente analytics, niente crash report automatici.
- Backup Android di sistema: solo l'archivio già cifrato. WebView senza debug nelle build di rilascio.
- Se si perdono **password e codice di recupero** i dati non si recuperano (per scelta: nessuno ne ha una copia).
- Testi legali: `public/privacy.html`, `public/termini.html`.

## 10. Android, sito e iPhone

| | Android (app) | Sito (Chrome) | iPhone (Safari, dalla Home) |
| --- | --- | --- | --- |
| Installazione | APK / Google Play | "Installa app" | Condividi › Aggiungi a Home |
| Sblocco biometrico | impronta (plugin nativo) | WebAuthn PRF dove c'è | Face/Touch ID da iOS 18 |
| File salvati | Download/Quadra | download del browser | "Salva in File" |
| Notifiche scadenze | sì, locali | no | avvisi del Calendario (`.ics`) |
| Promemoria spese 14 e 22 | sì, locali | no | due eventi nel Calendario (`.ics`) |
| Condividi → Quadra | sì | no | no |
| Google Drive | sì (client Android) | serve l'ID client web | serve l'ID client web |
| Pubblicità / abbonamento | sì | no | no |

## 11. Modello di business

App **gratuita con un banner AdMob** discreto (Cruscotto e Conti, solo dopo la guida, consenso GDPR con UMP); l'abbonamento **0,50 €/mese** su Google Play toglie la pubblicità. Finché non ci sono gli ID AdMob veri l'app usa gli annunci di prova di Google ([pubblicita-admob.md](pubblicita-admob.md)).

---

# Parte B · Test e debug

## 12. Architettura in breve

```text
React 19 + TypeScript + Vite  ──>  SQLite in WebAssembly (sql.js, in memoria)
                                     │ dopo ogni modifica
                                     ▼
                     cifratura AES-GCM (chiave dalla password)
                       │                 │                    │
                  IndexedDB        file .finbak        Google Drive appDataFolder
                (archivio)      (backup manuale)       (backup automatico, opzionale)
Android: stessa app dentro Capacitor 8 + plugin Java propri.  iPhone: PWA.
```

Regole fisse: importi **sempre in centesimi interi**; date testo `AAAA-MM-GG`; migrazioni dello schema **solo in coda** (`src/db/schema.ts`); mai dati reali nel repository; ogni funzione deve andare **offline**.

## 13. Dove sta ogni cosa nel codice

| Cosa | File |
| --- | --- |
| Schede e barra in basso, + fisso, Backup/Blocca/Nascondi | `src/ui/App.tsx` |
| Accesso, creazione profilo, ripristino, elimina profilo (modi `unlock/create/restore/device/forgot/newpin/delete`) | `src/ui/LockScreen.tsx`, `src/ui/session.ts` (blocco dopo 5 min) |
| Password, cifratura, recupero, impronta | `src/crypto/password.ts`, `vault.ts`, `recovery.ts`, `biometric.ts` |
| Profili e archivio IndexedDB | `src/storage/profiles.ts`, `src/storage/idb.ts` |
| Database e migrazioni | `src/db/database.ts`, `src/db/schema.ts` |
| Dati di esempio | `src/domain/demo.ts` |
| Configurazione guidata, guida, novità | `src/domain/onboarding.ts`, `src/ui/Onboarding.tsx`, `src/ui/Tour.tsx`, `src/ui/WhatsNew.tsx` |
| Cruscotto, torta, liquidità libera | `src/ui/Dashboard.tsx`, `src/ui/PieCard.tsx`, `src/ui/Available.tsx`, `src/domain/available.ts`, `src/domain/stats.ts`, `src/domain/periods.ts` |
| Movimenti (lista, tabella, calendario, selezione) | `src/ui/Transactions.tsx`, `src/ui/Selection.tsx`, `src/ui/TxExtras.tsx`, `src/ui/Calendar.tsx`, `src/domain/calendar.ts` |
| Spesa condivisa, scontrino diviso, allegati | `src/ui/Shared.tsx`, `src/domain/splits.ts`, `src/domain/attachments.ts` |
| Categorie automatiche | `src/domain/rules.ts`, `src/domain/dictionary.ts`, `src/domain/categories.ts` |
| Import | `src/ui/Import.tsx`, `src/import/readers.ts`, `mapping.ts`, `structured.ts`, `src/domain/transfers.ts` (giroconti) |
| Conti, colori | `src/ui/Accounts.tsx`, `src/domain/repo.ts`, `src/domain/overview.ts` |
| Buoni pasto e welfare (conto a buoni, carico, spesa, conversione) | `src/domain/vouchers.ts`, `src/ui/Vouchers.tsx`; colonne `accounts.voucher/unit_cents/voucher_base` e `transactions.vouchers` (migrazione v23) |
| Giroconto rapido ed etichette dei giroconti | `src/ui/TransferEditor.tsx`, `transferPair` in `src/ui/Selection.tsx`, `repo.addTransfer`, `TRANSFER_TAGS` in `src/domain/extras.ts`, `TagPicker` in `src/ui/TxExtras.tsx` |
| Mutui, prestiti, obiettivi, salvadanai | `src/ui/Wealth.tsx`, `src/ui/Goals.tsx`, `src/domain/plans.ts`, `src/domain/planRepo.ts`, `src/domain/month.ts` |
| Investimenti, titoli, pensione, scenari | `src/ui/Investments.tsx`, `Holdings.tsx`, `Pension.tsx`, `src/domain/investRepo.ts`, `holdings.ts`, `pension.ts`, `scenarios.ts` |
| Immobili, IMU | `src/ui/Properties.tsx`, `src/domain/fisco.ts` |
| Persone | `src/ui/People.tsx`, `src/domain/peopleRepo.ts` |
| Abbinamento movimento ↔ scadenza/abbonamento, nomi simili, "Sono indeciso" | `src/domain/matching.ts`, `matchPlans` in `src/domain/planRepo.ts`, `src/ui/MatchDoubts.tsx` |
| Piano: scadenze, voce pianificata, abbonamenti, affitti, budget, previsione | `src/ui/Plan.tsx`, `PlannedItem.tsx`, `Subscriptions.tsx`, `Rentals.tsx`, `Future.tsx`, `Outlook.tsx`, `Duplicates.tsx`, `src/domain/subscriptions.ts`, `rentals.ts`, `outlook.ts` |
| Report PDF/Excel, export CSV/JSON | `src/ui/PeriodReport.tsx`, `src/domain/periodReport.ts`, `exportPdf.ts`, `exportData.ts`, `src/ui/ExportData.tsx` |
| Altro, backup, feedback | `src/ui/More.tsx`, `src/platform/support.ts` |
| Google Drive | `src/platform/drive.ts`, `account.ts`, `googleConfig.ts`, `src/ui/driveSync.ts`, `src/domain/driveFiles.ts`, `docs/google-drive.md` |
| Notifiche e promemoria delle spese | `src/platform/notify.ts`, `src/domain/notifyPlan.ts`, `src/domain/dailyReminder.ts`, `src/ui/NotifyAsk.tsx` |
| Pubblicità, abbonamento, recensione | `src/platform/ads.ts`, `billing.ts`, `review.ts`, `src/ui/NativeShell.tsx` |
| Differenze sito/Android/iPhone | `src/platform/native.ts`, `ios.ts`, `src/ui/IosShell.tsx` |
| Errori a schermo | `src/ui/ErrorBoundary.tsx` |
| Plugin Android propri | `android/app/src/main/java/io/github/antrizz/quadra/` (`AccountPlugin`, `BiometricPlugin`, `FilesPlugin`, `PrintPlugin`, `ShareInPlugin`) |
| Test automatici (Vitest, 359 casi in 50 file) | `tests/*.test.ts`, file di prova inventati in `tests/fixtures/` |

## 14. Flussi principali, passo per passo

**Creazione profilo** → `LockScreen` modo `create` → `createVault` (deriva la chiave, crea il DB vuoto con lo schema) → configurazione guidata → guida → (Android) richiesta notifiche → banner solo dopo la guida.

**Salvataggio** → ogni scrittura nel DB avvisa la sessione → database esportato, cifrato, scritto in IndexedDB; spia del backup in alto (verde/arancio/rosso). Con Drive: upload 30 s dopo l'ultima modifica e subito quando l'app va in sottofondo; su Drive l'ultima copia + una al giorno per 7 giorni.

**Import** → `readBankFile` (decodifica, formato standard o griglia) → `detectMapping`/`refineMapping` (colonne, segni, colonna importo zero) → anteprima → scrittura con controllo doppioni, giroconti, saldo fissato → `autoMerge` (`src/domain/autoMerge.ts`: unioni in `merge_log`, migrazione v24, per poterle annullare; dubbi in `meta.merge_doubts`) → `bankImport.ts` toglie le voci a mano non confermate (`set_aside`, migrazione v25) → categorie da regole + dizionario → abbinamento a rate, scadenze e abbonamenti (`matchPlans`: sicuri abbinati, dubbi salvati in `meta.match_doubts`, "No" in `meta.match_rejected`) → riepilogo con la scheda "Sono indeciso".

**Giroconto rapido** → `AccountStrip` tiene l'ordine dei conti toccati → con due conti della stessa valuta (`transferPair`) il + apre `TransferEditor` → `repo.addTransfer` scrive uscita e entrata nella stessa transazione del DB e le collega (`linkTransfer`), con le etichette scelte su tutte e due le metà. Con un conto di buoni pasto `transferPair` non propone il giroconto e `addTransfer` lo rifiuta.

**Buoni pasto** → `addVoucherMove`: righe taglio × quantità in `transactions.vouchers` (con il segno), `amount_cents` = quantità × valore, categoria ed etichetta automatiche. Buoni in mano = `voucher_base` + somma delle righe (`voucherStock`); `loose_cents` ≠ 0 vuol dire un saldo che non torna con i buoni. `updateTransaction` tiene importo e verso, `moveTransaction` rifiuta, `detectTransfers` li salta all'import.

**Buoni pasto all'import** → `applyMapping` mette la colonna buoni in `ParseResult.vouchers` → `importVoucherRows` (`src/domain/voucherImport.ts`) li compone in buoni interi e chiama `addVoucherMove` con impronta e lo stesso `import_batch_id` degli euro; anteprima con `previewVoucherRows` (prova e annulla). Dentro `Db.dryRun` le schermate non vengono avvisate.

**Promemoria delle spese** → `syncNotifications` programma 14 giorni alla volta le notifiche delle 14 e delle 22 (`dailyReminder.ts`), saltando le fasce in cui `MAX(transactions.created_at)` è già dentro; il tocco apre il + (`extra.open = 'nuovo'`).

**Liquidità libera** → conti con "Conta nella liquidità" → meno le uscite pianificate fino alla data (scadenze, rate, F24, abbonamenti, canoni, con il conto di ogni voce da `plan_accounts`) → barra verde/rossa.

**Voce pianificata** → tocco su una voce (Scadenze, Calendario, "Cosa c'è nel rosso") → `PlannedItemSheet`: conto per tutta la serie (sul promemoria/prestito) o solo per la voce (`plan_accounts`, chiave `r{id}-{data}`, `l{id}-{n}`, `imu…`).

**Ripristino** → file `.finbak` o Drive → password del backup → archivio sostituito; versioni più nuove dello schema vengono rifiutate per non rovinare i dati.

## 15. Comandi

Serve **Node.js 22**.

```bash
npm install
npm run dev            # sviluppo su http://localhost:5173
npm test               # test della logica (Vitest)
npm run typecheck
npm run build          # dist/
npm run robot          # dopo il build: robot "da estraneo" (giro completo > 10 min)
npm run robot -- solo-flussi   # solo import e backup con password (veloce)
npm run robot -- solo-crawl    # solo il giro di tutti i pulsanti
npm run robot -- solo-guida    # solo la guida introduttiva: ogni passo, tasto illuminato, scheda nello schermo
npm run iphone:check   # prova con WebKit alle misure di iPhone SE, 15, 15 Pro Max
npm run doc:shots      # immagini di questo documento (docs/img/)
npm run doc:pdf        # questo documento in PDF (docs/QUADRA.pdf, non salvato nel repo)
npm run store:assets   # immagini per la scheda Google Play (docs/store/)
npm run android:sync   # build + copia in android/ (poi npx cap open android)
```

Il **robot** (`scripts/robot.mjs`) apre i dati di esempio su un Pixel 7 simulato, tocca ogni pulsante non pericoloso e segnala errori JavaScript, schermate in errore, `NaN`/`undefined` a schermo, avvisi "Non è andata" e pagine più larghe del telefono; poi prova import e backup con password (`prova-2468`) e infine la guida introduttiva passo per passo. Nel contenitore di sviluppo il giro completo supera i limiti di tempo: si lancia a pezzi (`solo-crawl`, `solo-flussi`, `solo-guida`).
Playwright: se `import 'playwright'` non si trova, collegare quello installato nel sistema (`ln -s <cartella globale>/playwright node_modules/playwright`).

## 16. Pubblicazione

| Cosa | Come |
| --- | --- |
| Sito | ogni push su `main` → `.github/workflows/pages.yml` → GitHub Pages |
| APK di prova | `.github/workflows/android.yml`: da `main` nella pre-release `apk-di-prova`; da una PR nel ramo `apk-pr`. Chiave di prova fissa (`android/app/debug-prova.keystore`): si aggiorna senza disinstallare |
| Bundle Play `.aab` | stesso workflow, se nei segreti ci sono `QUADRA_KEYSTORE_BASE64` e gli altri dati della chiave |
| Prova iPhone | `.github/workflows/iphone.yml` (WebKit) |

Prima di ogni rilascio: aumentare `APP_VERSION` (`src/version.ts`), `package.json` e `versionName` in `android/app/build.gradle` (il `versionCode` lo dà il workflow con `QUADRA_VERSION_CODE`); aggiungere le note in `src/ui/WhatsNew.tsx`; `npm test`, `npm run build`, robot.
Cambiare indirizzo del sito **non sposta i dati** (IndexedDB è legato all'indirizzo): prima serve un backup.

## 17. Problemi noti e trappole

- **Proxy dei plugin Capacitor**: un plugin è un proxy che risponde a qualsiasi nome, anche `then`. Se lo si restituisce da una Promise o da una funzione `async`, JavaScript lo scambia per una promessa e chiama `then()` → errore Android *"LocalNotifications.then() is not implemented"* (corretto nella 1.8.1). Regola: restituire il modulo e leggere il plugin **dopo** l'`await` (vedi commenti in `src/platform/notify.ts` e `account.ts`).
- **Impronta Android**: il prompt non va aperto prima che l'app sia in primo piano (fix 1.4.1, `BiometricPlugin.java`).
- **Sito e Google**: il popup di Google viene bloccato se non nasce da un tocco; sul sito il collegamento a Drive si fa solo da Altro, non alla creazione del profilo. Il token web dura circa un'ora, poi serve un tocco per ricollegare.
- **iPhone**: i dati creati in una scheda di Safari non passano all'app aggiunta alla Home; niente notifiche programmate senza server.
- **Archivio più nuovo dell'app**: aprirlo con una versione vecchia è bloccato apposta.
- **Buoni pasto**: tutto quello che cambia il saldo in € senza cambiare i buoni (giroconto, cambio di verso, spostamento, saldo iniziale, allinea alla banca) è bloccato dalla 1.14 (collaudo del 16/12). Un import nel conto dei buoni resta possibile ma crea euro «sciolti» (`loose_cents`).
- **Repository**: mai `git add -A` con `node_modules` collegato con un link: il link entra nel commit e rompe la build di Android.
- Minori lasciati aperti: un conto passato a buoni e poi tornato in euro resta di tipo «Buoni pasto e welfare» (fuori dalla liquidità) finché non si cambia il tipo a mano.

## 18. Cose in attesa

- **Google/Drive**: manca l'**ID client web** di Google Cloud (variabile del repository `GOOGLE_WEB_CLIENT_ID`); senza, sul sito e su iPhone il pulsante Google non compare. Su Android serve il client Android con SHA-1 della chiave di prova e poi quello della firma Play. Passi in [google-drive.md](google-drive.md).
- **AdMob**: ID dell'app e del banner veri (ora annunci di prova).
- **Google Play**: account sviluppatore, test chiuso di 14 giorni con almeno 12 tester, scheda dello store ([lancio-play.md](lancio-play.md)), email di assistenza.
- **Impresa** (fatture, IVA, PAC/UMA): tolta nella 1.8.0, tornerà con gli sviluppi futuri (recupero dalla cronologia, vedi [ROADMAP.md](ROADMAP.md)).

## 19. Lista di prova manuale

1. Installa l'APK sopra la versione precedente: i dati restano, compaiono le Novità.
2. Crea un profilo nuovo con password suggerita; salvala; blocca e rientra con impronta e con password salvata.
3. Configurazione guidata con due conti; salta la guida; il banner compare solo dopo.
4. Importa un CSV e un file standard (OFX o CAMT) nei due conti; reimporta lo stesso file: zero nuovi, doppioni saltati.
5. Aggiungi un movimento col +; cambiagli conto; segnalo come spesa condivisa.
6. Crea un mutuo e una scadenza; assegna il conto a una sola rata; controlla la barra della liquidità con 1M e 6M.
7. "Fatto" su una rata e annullalo; aggiungi un affitto simile a una scadenza: deve chiedere del doppione.
8. Report 1M in PDF ed Excel; backup `.finbak` con password; ripristino in un altro profilo.
9. Attiva le notifiche e manda la notifica di prova.
10. Tema scuro, Nascondi saldi, feedback via WhatsApp.
11. Abbonamento a mano da 22 €; importa un file con 21,97 € e nome simile: abbinato da solo. Con 24 € o un nome diverso compare "Sono indeciso": Sì aggiorna il prezzo, No non lo richiede.
12. Giroconto rapido: tocca due conti in alto, poi il +; ⇄ inverte; metti l'etichetta «Piano d'accumulo»: deve comparire su uscita ed entrata. Con il conto dei buoni pasto la scritta del giroconto non compare.
13. Buoni pasto: crea il conto (valore 8 €, 10 buoni), carica 18 buoni, spendine 3, cambia valore a 9 €: «25 buoni», si spendono prima quelli da 8 €. Su un movimento a buoni Uscita/Entrata e conto sono bloccati.
14. Promemoria delle spese: Altro › Backup, password e impronta, spegni e riaccendi; con un movimento segnato dopo le 14 la notifica delle 22 non arriva.
15. Guida: Altro › Guida introduttiva, 11 passi, ognuno illumina il suo tasto (la scelta dei conti compare con almeno due conti).
