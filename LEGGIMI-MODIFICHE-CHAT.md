# Attenzione: modifiche fatte in chat (Quadra 1.12.0)

Questo ramo (`attenzione-modifiche-in-chat`) contiene la **1.12.0**, preparata il 13/12/2026 in una chat di Claude fuori dal progetto, a partire dagli screenshot e dalle richieste di Anto.

**Non è ancora unito a niente.** Parte dalla 1.11.0 (ramo `claude/project-thread-dqnrsg`, PR #36), che è la versione installata sul telefono. `main` è ancora alla 1.9.0.

## Situazione dei rami al 13/12

| Ramo | Versione | Stato |
|---|---|---|
| `main` | 1.9.0 | ferma all'11/12 |
| `claude/project-thread-dqnrsg` (PR #36) | 1.11.0 | sul telefono, non unita a `main` |
| `attenzione-modifiche-in-chat` | 1.12.0 | questo ramo, parte dalla 1.11 |
| `claude/project-thread-mdh1zb` | 1.10.0 | contiene "eliminare un profilo dalla schermata di accesso" (commit `25a24df`), **assente nella 1.11**: da valutare se serve ancora con il nuovo accesso a nome utente e password |

### Proposta per allinearsi

1. Unire la PR #36 a `main` (così `main` = 1.11, quella sul telefono).
2. Aprire una PR da questo ramo verso `main` e unirla dopo aver provato l'APK.
3. Da lì in poi: ogni sessione parte da `main` aggiornato e finisce con una PR verso `main`.

## Cosa è cambiato

### Esportazione: un solo report completo
- PDF ed Excel escono da **un posto solo**: Altro › **Report**. Prima c'erano due esportazioni diverse e incomplete.
- Periodi: 1M, 2M, 3M, 5M, 1A e **Tutto** (dal primo movimento).
- Il **PDF apre con la panoramica**: patrimonio netto, liquidità di oggi (libera e impegnata), entrate, spese e totale del periodo, **torte** "Dove vanno i soldi" e "Da dove arrivano", pagina "Dove sono i soldi oggi" con i conti nei loro colori.
- Poi seguono le tabelle: riepilogo, spese ed entrate per categoria, mese per mese, dove spendi, spese più grandi, conti, finanziamenti, scadenze, obiettivi (se ci sono) e movimenti. L'Excel ha gli stessi fogli.
- Se nel periodo non ci sono movimenti, la pagina lo dice invece di mostrare tre zeri.
- In Backup restano solo **CSV e JSON** (con un pulsante che porta al Report).
- File: `src/domain/overview.ts` (nuovo), `src/domain/periodReport.ts`, `src/domain/exportPdf.ts`, `src/ui/PeriodReport.tsx`, `src/ui/ExportData.tsx`.

### Conti
- Tolto l'**elenco dei conti dal Cruscotto**: sta solo nella pagina Conti.
- Nella pagina Conti le icone hanno il **colore scelto per il conto** (pieno, icona bianca). I conti senza colore ne hanno uno fisso.
- La barra del totale è divisa **per conto**, con gli stessi colori.
- File: `src/ui/Dashboard.tsx`, `src/ui/Accounts.tsx`, `src/ui/styles.css`.

### Piano
- Abbonamenti e affitti/noleggi: "Ogni quanto" usa la **stessa barra** del resto dell'app (1M, 2M, 3M, 6M, 1A). Componente `RecurrenceBar` in `src/ui/common.tsx`.
- **"Fatto" sulle rate** dei finanziamenti: compare sulla prossima rata di ognuno. Si può registrare anche il movimento, oppure segnarla pagata e aspettare l'import. Dopo la 1/2 compare la 2/2. Funzione `completeInstallment` in `src/domain/planRepo.ts`; le rate segnate a mano stanno nel meta `paid_installments:<id>`.
- **Doppioni**: dopo aver salvato un affitto, noleggio o abbonamento, se in Scadenze c'è una spesa ricorrente simile (stesso importo, nome simile, o per la casa "affitto/canone/condominio") chiede **"Avevi già inserito questa spesa in Scadenze?"** e permette di eliminarla. Funzione `similarReminders` in `planRepo.ts`, finestra in `src/ui/Duplicates.tsx` (nuovo).
- **Maiuscole**: "Da Conto…", "Su Conto…", "Conto da scegliere", "Rate da…", "Conto delle rate da scegliere".
- Tolta la freccia "›" che restava staccata sotto le voci (Scadenze, Calendario, Liquidità, finanziamenti). I titoli lunghi ("Mutuo casa: rata 38/300") vanno a capo invece di essere tagliati.

### Movimenti in tabella
- Data in **numeri** (gg/mm/aaaa).
- Al posto del testo della categoria c'è la sua **icona** (il nome compare toccandola); giroconti con la loro icona.
- Nome del conto nel **colore del conto**.
- Ultima riga come vera **riga di totale**: "Totale" con la data di oggi, entrate, uscite e cifra finale. Tolto "giroconti esclusi".
- Su telefono la tabella sta intera nello schermo, importo compreso.
- File: `src/ui/Transactions.tsx`, `src/ui/styles.css`.

### Guida e pubblicità
- La **pubblicità parte solo dopo** la guida introduttiva (finita o saltata) e non compare mai sopra la guida. File: `src/ui/App.tsx`, `src/platform/ads.ts`, `src/ui/Tour.tsx`.
- **Testi della guida aggiornati** a com'è l'app ora: cruscotto con liquidità e torta, movimenti in lista/tabella/calendario, conti con i colori, Piano con abbonamenti e affitti, backup anche su Google Drive, Report in Altro.

### Testi superflui tolti
- Spiegazioni sotto le voci del menu Altro, sotto la torta, nelle pagine Abbonamenti e Affitti, nei campi dei moduli. Restano in Piano (dove servono) e restano gli avvisi importanti (file non cifrati, conto in rosso, backup).

### Altri punti dagli screenshot
- **Barra di stato** su Android: ora e batteria seguono il tema dell'app (prima si leggevano male). File: `src/ui/theme.tsx`, `src/main.tsx`.
- Calendario: "In arrivo" diviso in **Da incassare** e **Da pagare**. File: `src/domain/calendar.ts`, `src/ui/Calendar.tsx`.
- Liquidità: etichette **1G, 5G, 1M, 3M, 6M, 1A** (prima 1D e 1Y).
- Nell'app Android non compare più il messaggio "Archiviazione protetta dal browser…".

### Versione
- 1.12.0 in `src/version.ts`, `package.json`, `android/app/build.gradle`, con nota nelle Novità (`src/ui/WhatsNew.tsx`).

## Verifiche fatte
- `npm test`: 40 file, **271 test passati** (nuovi in `tests/v1120-feedback.test.ts`: rate segnate pagate, doppioni in Scadenze, report completo con PDF).
- `npm run build`: ok.
- Controllo a schermo con i **dati di esempio** su viewport da telefono: cruscotto, conti, tabella movimenti, Scadenze con "Fatto" sulla rata, affitto con domanda sui doppioni, Report e PDF generato. Nessun errore JavaScript.

## Non verificato
- **Pubblicità e barra di stato**: si vedono solo sul telefono, vanno provate sull'APK.
- **Report a zero sul telefono**: con i dati di prova le cifre sono giuste. Probabilmente in quel momento l'archivio era vuoto (era appena partita la guida, che parte solo su un archivio nuovo), ma non è stato verificato. Se c'erano movimenti veri, controllare il profilo o recuperare un backup.
