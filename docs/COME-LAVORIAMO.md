# Come lavoriamo su Quadra (Anto e Claude)

In breve: **ogni richiesta diventa una issue su GitHub, ogni issue un ramo e una PR che parte da `main`, e niente entra in `main` senza i test verdi e il tuo ok.** Tu decidi *cosa* e *quando*, io decido *come* e ti dico *cosa rischia*.

## 1. Come facevano gli sviluppatori prima dell'AI

I team si tenevano sotto controllo con pochi strumenti, sempre gli stessi da vent'anni. Ecco cosa sono e come li usiamo noi.

| Strumento | Cos'è | In Quadra |
| --- | --- | --- |
| **Backlog** (issue tracker: Jira, GitHub Issues, Trello) | l'elenco unico di tutto ciò che c'è da fare: bug, idee, modifiche. Niente si fa se non è lì, niente si dimentica perché è lì | [Issues del repository](https://github.com/AntRizz/quadra/issues), con etichette e milestone |
| **Product owner** | la persona che decide priorità e "cosa", e accetta il lavoro finito | tu |
| **Roadmap e milestone** | il piano a grandi blocchi (versioni, lancio) e la data indicativa | [ROADMAP.md](ROADMAP.md) + milestone su GitHub (es. "1.14", "Lancio Play") |
| **Rami e pull request** (PR) | ogni modifica si fa su una copia separata del codice (ramo) e si propone con una PR; qualcuno la rivede prima di unirla al codice principale (`main`) | un ramo e una PR per issue, sempre da `main` aggiornato |
| **Code review** | un secondo paio d'occhi sulla PR | io rileggo e lancio i controlli; tu provi l'APK della PR e dai l'ok |
| **Integrazione continua** (CI) | a ogni PR una macchina compila e fa girare i test da sola | GitHub Actions: test, APK della PR, prova iPhone |
| **Test automatici** | piccoli programmi che verificano che i calcoli diano il risultato atteso; se una modifica rompe una cosa vecchia, il test diventa rosso | `tests/` (oltre 280 casi), più il robot che tocca ogni pulsante |
| **Versioni semantiche** (SemVer) | numero `MAGGIORE.MINORE.CORREZIONE`: 1.13.**1** = correzione, 1.**14**.0 = funzione nuova, **2**.0.0 = cambio che rompe la compatibilità | `src/version.ts`, note in "Novità" |
| **Changelog** | l'elenco di cosa è cambiato in ogni versione | Novità nell'app (`WhatsNew.tsx`) + storico in [ROADMAP.md](ROADMAP.md) |
| **Design system** | le regole fisse dell'aspetto: colori, spazi, caratteri, componenti (pulsante, scheda, campo) riusati ovunque | variabili di colore in `styles.css`, componenti in `common.tsx`, tema chiaro/scuro e blu |
| **Definizione di "fatto"** | la lista di controllo che ogni lavoro deve superare prima di dirsi finito | §7 qui sotto |
| **Kanban / sprint** | il lavoro passa per colonne (da fare → in corso → da provare → fatto) o a blocchi di 1-2 settimane | le etichette di stato e le PR aperte fanno da colonne |

## 2. Chi decide cosa

| Decisione | Chi |
| --- | --- |
| Cosa fare, priorità, quando rilasciare | **Anto** |
| Come farlo (codice, struttura, librerie, test) | **Claude**, spiegando la scelta in una riga |
| Scelte reversibili (nomi, ordine dei lavori, dettagli di interfaccia coerenti col resto) | **Claude** decide e procede |
| Unire una PR in `main` (va online sul sito e nell'APK) | **Anto**, con la scheda "Unisci" |
| Passi irreversibili o esterni: pubblicare su Play, dati e account, pagamenti, rendere privato il repo | **Anto** |
| Una funzione nuova grande o che cambia come si usa l'app | **Anto**, su una proposta breve di Claude |

## 3. Il percorso di una richiesta

```text
 Tu scrivi la richiesta (anche a voce, anche disordinata)
   ↓
 Claude la trasforma in una o più issue (tipo, area, dimensione, milestone) e te le elenca
   ↓  per le richieste grandi: proposta breve (cosa cambia, moduli toccati, rischio) → tuo ok
 Un thread per issue: ramo nuovo da main → modifica + test → PR "Chiude #N"
   ↓
 GitHub fa girare test e build; la PR produce il suo APK di prova
   ↓
 Tu provi (APK o sito) e rispondi sulla scheda: Unisci / Correggi
   ↓
 Unita in main → sito aggiornato da solo → issue chiusa da sola
   ↓  quando le PR della milestone sono unite
 PR di rilascio: numero di versione, Novità, documento QUADRA.md e PDF, APK in project-files
```

## 4. Tipi di richiesta e come le gestiamo

| Tipo | Esempi | Come procediamo | Versione |
| --- | --- | --- | --- |
| **Correzione o piccola modifica** | un testo sbagliato, un calcolo che non torna, un pulsante che non va | issue + PR subito, senza proposta prima | correzione (1.13.**1**) |
| **Modifica grande o funzione nuova** | un nuovo report, l'abbinamento degli abbonamenti | proposta di 5-10 righe (cosa vedrai, moduli dalla [mappa](MAPPA-MODULI.md), rischio, test) → tuo ok → una o più PR piccole | minore (1.**14**.0) |
| **Solo design** di una schermata | il calendario più leggibile | PR con immagini **prima/dopo** nella descrizione; tocca solo l'aspetto | correzione o minore |
| **Uniformare il design** | tutti i pulsanti uguali, stessi spazi ovunque | prima si fissa la regola nel design system (una PR piccola: colori, spazi, componente), poi si applica **schermata per schermata**, una PR per gruppo di schermate | minore |
| **Funzione intrecciata alle altre** | una voce nuova che deve finire in Piano, calendario, liquidità e report | proposta con l'elenco dei moduli toccati e l'**ordine** delle PR (prima il dato, poi l'agenda, poi le schermate); le PR sulle zone calde vanno in fila | minore |
| **Bug urgente** sull'app già installata | l'app si blocca, un saldo sbagliato | precedenza su tutto, PR da sola, rilascio subito | correzione |

## 5. Lavori in parallelo senza conflitti

Il conflitto nasce quando due PR cambiano **lo stesso pezzo dello stesso file**. Le regole:

1. **Ogni lavoro parte da `main` aggiornato** e finisce con una PR verso `main`. Mai un ramo sopra un altro ramo non unito, mai lavori fuori dal repository (come la chat esterna del 13/12, che ha richiesto un allineamento).
2. **Una PR = una issue = una cosa.** PR piccole si provano e si uniscono in fretta; le grandi restano aperte e si scontrano.
3. **Zone calde in fila**: i file elencati nella [mappa dei moduli](MAPPA-MODULI.md#zone-calde-file-condivisi-da-più-moduli) (schema del database, agenda, stili comuni…) li tocca **un thread alla volta**. Se due issue li toccano entrambe, la seconda porta l'etichetta `bloccata` con "dopo #N".
4. **Versione e Novità solo nella PR di rilascio**: le PR normali non cambiano il numero di versione (era la prima causa di conflitti). Scrivono la loro riga di Novità nella descrizione della PR; la PR di rilascio le raccoglie.
5. **Migrazioni del database una per PR**, sempre in coda; se due PR ne hanno una, la seconda si aggiorna dopo che la prima è entrata.
6. Quando una PR entra in `main`, le altre aperte si aggiornano da `main` prima di essere provate.

Così una tua richiesta come "sistema il calendario, uniforma i pulsanti e aggiungi le bollette in liquidità" diventa tre issue e tre thread: calendario (solo vista) e pulsanti (solo stile) vanno in parallelo; le bollette toccano l'agenda e partono subito anche loro, perché nessuno degli altri due la tocca.

## 6. Come scrivermi una richiesta

Basta un messaggio normale. Mi aiuta avere, se le sai:

- **Cosa vedi** oggi (meglio con uno screenshot, **coperte le cifre vere**);
- **Cosa vorresti** vedere o poter fare;
- **Un esempio** con numeri inventati;
- **Quanto è urgente** (blocca l'uso / mi serve presto / quando capita).

Se mandi più cose insieme, le divido io in issue e ti rispondo con l'elenco e l'ordine proposto. Nella pagina Issues ci sono anche i moduli già pronti (Bug, Modifica, Funzione nuova, Design) se preferisci scriverle tu.

## 7. Definizione di "fatto"

Una PR è pronta per il tuo ok quando:

- [ ] fa una cosa sola ed è collegata alla sua issue ("Chiude #N");
- [ ] parte da `main` aggiornato e non ha conflitti;
- [ ] `npm test` e `npm run typecheck` verdi; test nuovi per ogni regola nuova o bug corretto;
- [ ] il robot non trova errori (per le modifiche all'interfaccia);
- [ ] la descrizione dice **moduli toccati e rischio** (dalla mappa) e come provarla, con immagini se cambia l'aspetto;
- [ ] solo dati inventati: mai cifre, nomi o file reali di Anto;
- [ ] documenti aggiornati se cambia il comportamento: [QUADRA.md](QUADRA.md), [MAPPA-MODULI.md](MAPPA-MODULI.md), [ROADMAP.md](ROADMAP.md).

Un rilascio è fatto quando: versione aumentata, Novità scritte, PDF del documento rifatto, APK di `main` (uno solo) in project-files, sito controllato.

## 8. Etichette e milestone

| Gruppo | Etichette |
| --- | --- |
| Tipo | `bug`, `piccola modifica`, `funzione`, `design`, `uniformità design`, `documentation` |
| Area (dalla mappa) | `area: import`, `area: piano`, `area: movimenti`, `area: calendario`, `area: conti`, `area: report`, `area: accesso`, `area: backup`, `area: aspetto`, `area: android`, `area: iphone` |
| Dimensione | `S` (meno di un'ora), `M` (mezza giornata), `L` (più giorni: va divisa) |
| Stato | `da decidere` (serve Anto), `bloccata` (aspetta un'altra issue), `pronta da provare` |
| Priorità | `urgente` (solo se blocca l'uso) |

Milestone: una per versione (`1.14`, `1.15`…) più `Lancio Play`. La [ROADMAP](ROADMAP.md) resta la vista d'insieme; le milestone dicono cosa entra nella prossima versione.
