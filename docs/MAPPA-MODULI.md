# Mappa dei moduli di Quadra

A cosa serve: prima di cambiare una parte dell'app, sapere **cosa si tocca, cosa no, quanto è rischioso e quali test ci proteggono**.
Aggiornata alla **1.13.0** (13/12/2026). Va aggiornata quando un modulo nasce, sparisce o cambia dipendenze. I file sono elencati in [QUADRA.md §13](QUADRA.md#13-dove-sta-ogni-cosa-nel-codice).

## Come leggere la mappa

- **Scrive / legge**: se un modulo *scrive* dati (movimenti, saldi, scadenze), un errore lì si propaga a tutto ciò che li *legge*. Un modulo che *legge e basta* (calendario, torta, report) può sbagliare solo a schermo.
- **Rischio di regressione** (= rompere qualcosa che funzionava):
  - 🟢 basso: cambia solo l'aspetto o una schermata che legge e basta;
  - 🟡 medio: cambia calcoli mostrati in più posti;
  - 🔴 alto: tocca dati salvati, saldi, accesso o backup. Un errore qui può far perdere o falsare dati.
- **Test**: i file in `tests/` che controllano quel modulo (Vitest, girano da soli su ogni PR). I moduli solo grafici non hanno test automatici: li coprono il **robot** (`npm run robot`, tocca ogni pulsante), la **prova iPhone** e la **lista di prova manuale** ([QUADRA.md §19](QUADRA.md#19-lista-di-prova-manuale)).

## Il flusso dei dati in una figura

```text
 File della banca ──> IMPORT ──> MOVIMENTI ──┬──> categorie automatiche (regole + dizionario)
                         │                   ├──> abbinamento a scadenze, abbonamenti e rate  ──┐
                         │                   └──> restituzioni tra persone                     │
                         └──> saldo del conto (saldo fissato)                                  ▼
 Scadenze, rate, F24, abbonamenti, affitti ─────────────────────────────────────────>  AGENDA (planRepo.agenda)
                                                                                           │
          ┌──────────────┬──────────────────┬───────────────┬───────────────┬─────────────┤
          ▼              ▼                  ▼               ▼               ▼             ▼
     Calendario   Liquidità di oggi   Previsione/Outlook  Notifiche   Report ed export  Piano › Scadenze
```

**Il punto di snodo è l'agenda** (`agenda()` in `src/domain/planRepo.ts`): calendario, barra della liquidità, previsione, notifiche, report e Piano leggono tutti da lì. Cambiare *come si disegna* il calendario non tocca nessun altro; cambiare *cosa entra nell'agenda* cambia sei schermate insieme.

## I moduli

| # | Modulo | Scrive o legge | Cosa tocca | Cosa NON tocca | Dipende da | Rischio | Test automatici |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **Accesso e profili** (nome utente, password, impronta, blocco dopo 5 min) | scrive (archivio cifrato) | ingresso nell'app, cifratura di tutti i dati, profili sul telefono | calcoli, schermate interne | cifratura, IndexedDB, plugin impronta Android | 🔴 | `profiles`, `biometric`, `v1110-accesso-drive`, `logic` |
| 2 | **Database e schema** (tabelle, migrazioni) | scrive | **tutto** | – | sql.js | 🔴 massimo: migrazioni solo in coda, mai modificarne una vecchia | `plans`, `revisione` + tutti gli altri indirettamente |
| 3 | **Backup e Google Drive** | scrive | file `.finbak`, copia su Drive, ripristino | dati dentro l'app (li sostituisce solo al ripristino) | cifratura, account Google | 🔴 | `v160-backup`, `v1110-accesso-drive`, `v180-snellita` |
| 4 | **Import** (lettura file, colonne, doppioni, giroconti, saldo fissato) | scrive | movimenti, saldi dei conti, poi avvia categorie e abbinamenti | aspetto delle schermate | formati banca, regole, abbinamento piano | 🔴 | `formati-banche`, `mt940`, `structured`, `v160-import`, `doppioni-automatici`, `comanda-la-banca`, `saldo-fissato`, `mese-poi-estratto`, `logic`, `v153`, `buoni-import-satispay` |
| 5 | **Categorie automatiche** (regole, dizionario, storico) | scrive (categoria dei movimenti) | torta, budget, report, abbinamento categorie | saldi | movimenti | 🟡 | `categorize`, `logic` |
| 6 | **Abbinamento movimento ↔ piano** (rate, scadenze, abbonamenti, "Sono indeciso") | scrive (collega il movimento, fa avanzare la scadenza) | Piano, liquidità impegnata, abbonamenti | saldi, categorie già scelte a mano | import, agenda, nomi simili (`matching.ts`) | 🟡 | `plans`, `v1130-abbinamento`, `v190-liquidita-abbonamenti` |
| 7 | **Movimenti: elenco, tabella, scheda del movimento** | scrive (modifica, elimina, sposta conto) | saldi e tutto ciò che legge i movimenti | agenda | conti, categorie, persone | 🟡 | `sposta-conto`, `v153`, `shared`, `ricerca-movimenti` |
| 8 | **Tocco e pressione lunga** (selezione multipla, barra azioni di massa) | solo interfaccia; le azioni di massa scrivono | lista Movimenti, pulsante + (si nasconde mentre selezioni) | calcoli, altre schede | Movimenti | 🟡 interfaccia (un errore blocca i tocchi) | **nessuno automatico**: robot + prova manuale |
| 9 | **Calendario** (vista mese, giorno, voci pianificate) | legge | solo la vista Calendario | dati, liquidità, Piano | movimenti + agenda | 🟢 se cambi il disegno; 🟡 se cambi cosa legge | `v05`, `v131`, `shared` |
| 10 | **Agenda e Piano › Scadenze** (scadenze, rate, F24 IMU, conto di ogni voce) | scrive (scadenze, "Fatto", conto per voce) | calendario, liquidità, previsione, notifiche, report (vedi figura) | movimenti già importati | finanziamenti, IMU, abbonamenti, affitti | 🔴 | `plans`, `v1100-pianificate`, `v1120-feedback`, `fisco`, `finance-plus` |
| 11 | **Abbonamenti** (a mano e riconosciuti dai movimenti) | scrive (abbonamenti a mano) | Piano › Abbonamenti, liquidità impegnata, abbinamento all'import | saldi | movimenti, agenda | 🟡 | `v190-liquidita-abbonamenti`, `v05`, `v1130-abbinamento` |
| 12 | **Affitti e noleggi** | scrive | Piano, liquidità, doppioni con le Scadenze | – | agenda | 🟡 | `v190-liquidita-abbonamenti`, `v1120-feedback` |
| 13 | **Liquidità di oggi** (barra verde/rossa 1D…1Y) | legge | scheda in apertura del Cruscotto | dati | conti con "Conta nella liquidità", agenda, abbonamenti | 🟡 | `v190-liquidita-abbonamenti`, `v1100-pianificate`, `liquidita` |
| 14 | **Cruscotto e torta** (periodi, avvisi) | legge | prima schermata | dati | statistiche, avvisi del piano | 🟢 | `stats`, `v180-snellita`, `ambiti` |
| 15 | **Conti e saldi** (saldo iniziale, saldo fissato, colori) | scrive | **tutti i saldi**, liquidità, patrimonio | – | movimenti, storico saldi | 🔴 | `conti-buoni`, `saldo-fissato`, `liquidita`, `logic` |
| 15b | **Conti a buoni** (buoni pasto in buoni interi, welfare a voucher, passaggio a buoni di un conto esistente) | scrive (movimenti con `vouchers`, correzione del saldo come "Allinea al saldo") | saldo del conto, patrimonio (buoni e welfare) | liquidità (i buoni non ci contano) | conti, categorie "Spese con buoni", etichette, import Satispay (`voucherImport.ts`) | 🟡 | `v1140-buoni-welfare`, `conti-buoni`, `buoni-import-satispay` |
| 16 | **Mutui, prestiti, obiettivi, salvadanai** | scrive | rate nell'agenda, patrimonio netto | movimenti | piano di ammortamento | 🔴 per le rate | `plans`, `finance-plus`, `v13` |
| 17 | **Investimenti, pensione, immobili e IMU** | scrive | patrimonio, F24 IMU nell'agenda | movimenti | agenda (IMU) | 🟡 | `invest`, `v13`, `fisco` |
| 18 | **Persone e spese condivise** | scrive | crediti/debiti tra persone, avvisi | saldi dei conti | movimenti | 🟡 | `people`, `shared`, `sposta-conto` |
| 19 | **Report ed export** (PDF, Excel, CSV, JSON) | legge | solo i file generati | dati | quasi tutti i moduli in lettura | 🟢 | `v14` |
| 20 | **Notifiche** (scadenze + promemoria spese alle 14 e 22, `dailyReminder.ts`) | legge (agenda, ora dell’ultimo movimento) | promemoria sul telefono, tocco che apre il nuovo movimento | dati | agenda, plugin Capacitor | 🟡 (trappola del proxy `then()`, [QUADRA.md §17](QUADRA.md#17-problemi-noti-e-trappole)) | `affidabilita`, `promemoria-spese` |
| 21 | **Pubblicità, abbonamento, recensione** | legge | banner, acquisto in app, richiesta di recensione | dati | plugin AdMob, Play Billing | 🟡 | `ads`, `billing`, `review` |
| 22 | **Aspetto: tema, colori, componenti comuni, icone, grafici** | – | **tutte le schermate** | dati e calcoli | colori dei gruppi in `domain/groupColors.ts` (anche nel report PDF) | 🟢 per i dati, 🟡 per l'aspetto (cambia ovunque) | `v1160-colori` per i colori dei gruppi; il resto: robot, prova iPhone, `doc:shots` per confrontare prima/dopo |
| 23 | **Guscio dell'app** (schede in basso, +, guida, Novità, configurazione guidata) | scrive poco (impostazioni) | navigazione | calcoli | quasi tutto in lettura | 🟡 | `v13`, `v153`, `mese-poi-estratto` |
| 24 | **Piattaforme** (Android, iPhone, sito) | – | come l'app parte e usa file, impronta, condivisione | logica | Capacitor, plugin Java | 🟡 | build Android e prova WebKit in CI (`android.yml`, `iphone.yml`) |

## Zone calde (file condivisi da più moduli)

Due lavori in parallelo che toccano lo **stesso** file di questa lista rischiano di scontrarsi: si fanno uno dopo l'altro (vedi [COME-LAVORIAMO.md](COME-LAVORIAMO.md)).

| File | Perché è caldo |
| --- | --- |
| `src/db/schema.ts` | ogni nuovo dato salvato aggiunge una migrazione **in coda**: due PR con una migrazione ciascuna vanno in fila |
| `src/domain/planRepo.ts` | agenda, scadenze, rate, avvisi, abbinamento: è letto da sei schermate |
| `src/domain/repo.ts` | conti, movimenti, import: base di quasi tutto |
| `src/ui/styles.css` | aspetto di tutte le schermate |
| `src/ui/common.tsx` | pulsanti, schede, campi usati ovunque |
| `src/ui/Transactions.tsx` | elenco movimenti, tocco e pressione lunga, scheda del movimento |
| `src/version.ts`, `package.json`, `build.gradle`, `src/ui/WhatsNew.tsx` | numero di versione e Novità: si cambiano **solo nella PR di rilascio** |

## Esempi pratici: "se voglio cambiare…"

| Voglio cambiare… | Modulo | Cosa cambia di sicuro | Cosa resta com'è | Rischio |
| --- | --- | --- | --- | --- |
| l'aspetto del calendario (colori, puntini, giorno di oggi) | 9 | solo la vista Calendario | dati, liquidità, Piano, notifiche | 🟢 |
| cosa compare nel calendario (es. anche gli obiettivi) | 10 → 9 | calendario **e** liquidità, previsione, notifiche, report, perché si cambia l'agenda | movimenti e saldi | 🔴 |
| cosa succede al tocco o alla pressione lunga su un movimento | 8 | lista Movimenti e barra di selezione | calcoli e altre schede | 🟡 nessun test automatico: va provata a mano |
| il colore dei pulsanti o il carattere | 22 | tutte le schermate | dati | 🟢 per i dati |
| il riconoscimento di una banca nuova | 4 | solo i file di quella banca | file delle altre banche (i loro test lo verificano) | 🟡 |
| la tolleranza abbonamento ↔ estratto conto | 6 | abbinamento all'import, domande "Sono indeciso" | saldi, categorie già scelte | 🟡 |
| un campo nuovo in una scadenza (es. "fornitore") | 2 + 10 | migrazione del database, Piano, agenda | movimenti | 🔴 serve migrazione |
| una colonna nel report PDF | 19 | solo il PDF | app e dati | 🟢 |
