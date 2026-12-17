# Repository privato e sito su Cloudflare Pages

Perché: il codice di Quadra è proprietario (vedi `LICENSE`), ma con il repository pubblico chiunque può leggerlo e copiarlo.
GitHub Pages gratis funziona solo con repository pubblici, quindi il sito passa a Cloudflare Pages (gratis) e il repository diventa privato.

Tutti i passi li fa l'account **AntRizz** (proprietario del repository). Tempo: circa 20 minuti.

## 1. Backup dei dati (prima di tutto)

Il nuovo sito ha un indirizzo diverso: il browser lo tratta come un'app nuova e **non vede i dati** del vecchio indirizzo.

1. Apri Quadra dal vecchio indirizzo (https://antrizz.github.io/quadra/).
2. Fai un backup `.finbak` e salvalo in un posto sicuro (telefono e una seconda copia).

## 2. Account Cloudflare

1. Crea un account gratuito su https://dash.cloudflare.com/sign-up (conferma l'email).
2. **ID account**: nella pagina principale del pannello, menu ⋮ accanto al nome dell'account → "Copy account ID"
   (si trova anche nella barra a destra di *Workers & Pages*).
3. **Token**: icona profilo → *My Profile* → *API Tokens* → *Create Token* → *Create Custom Token*.
   - Nome: `quadra-github`
   - Permessi: *Account* · *Cloudflare Pages* · *Edit*
   - Account resources: il tuo account
   - *Continue to summary* → *Create Token* → copia il token (si vede una volta sola).

Il progetto Cloudflare "quadra" lo crea il workflow al primo giro: non serve crearlo a mano.

## 3. Segreti su GitHub

Su https://github.com/AntRizz/quadra → *Settings* → *Secrets and variables* → *Actions* → *New repository secret*:

| Nome | Valore |
|---|---|
| `CLOUDFLARE_API_TOKEN` | il token del punto 2 |
| `CLOUDFLARE_ACCOUNT_ID` | l'ID account del punto 2 |

I segreti della chiave Android (`QUADRA_KEYSTORE_*`) restano dove sono: non cambiano con la visibilità.

## 4. Prima pubblicazione

1. *Actions* → *Pubblica su Cloudflare Pages* → *Run workflow* (oppure basta unire una modifica in `main`).
2. A fine giro, l'indirizzo è nel pannello Cloudflare → *Workers & Pages* → *quadra*:
   di solito `https://quadra.pages.dev`; se il nome è già preso, Cloudflare aggiunge un suffisso (es. `quadra-abc.pages.dev`).

## 4b. Google Drive sul nuovo indirizzo

Il backup su Google Drive dal sito (e da iPhone) funziona solo dagli indirizzi autorizzati nel client web di Google.
Google Cloud Console → *API e servizi* → *Credenziali* → il client **Web** di Quadra →
*Origini JavaScript autorizzate* → *Aggiungi URI* → il nuovo indirizzo (es. `https://quadra.pages.dev`) → *Salva*.
Lascia anche `https://antrizz.github.io` finché non hai finito di spostarti. L'app Android non ne ha bisogno.

## 5. Spostare l'app sul telefono

1. Apri il nuovo indirizzo con Chrome → ⋮ → *Installa app*.
2. Crea il PIN e **ripristina il backup** del punto 1. Controlla conti, saldi e scadenze.
3. Solo quando è tutto a posto, disinstalla la vecchia app (icona di antrizz.github.io).
4. **iPhone** (Safari): stesso giro. Apri il nuovo indirizzo → Condividi → *Aggiungi alla schermata Home*, ripristina il backup, poi togli la vecchia icona.
5. **App Android (APK o Play)**: non serve nulla, i file sono dentro l'app e i dati restano dove sono.
6. Tester che usano il sito: mandagli il nuovo indirizzo e ricorda loro di fare il backup **prima** del punto 6.

## 6. Repository privato

*Settings* → *General* → in fondo *Danger Zone* → *Change repository visibility* → *Make private* → conferma.

Cosa succede:
- il vecchio sito `antrizz.github.io/quadra` smette di funzionare e chi lo apre vede un errore: i dati restano nel telefono
  ma non si raggiungono più finché il repository non torna pubblico (per questo il punto 5 va fatto prima);
- `pages.yml` si salta da solo; Cloudflare continua ad aggiornarsi a ogni push su `main`;
- le Actions dei repository privati consumano i minuti gratuiti: 2.000 al mese con GitHub Free.
  Al ritmo di dicembre 2026 (circa 15 giri di workflow al giorno, 1-2 minuti l'uno, arrotondati al minuto per job)
  si stimano 1.000-1.200 minuti al mese: ci si sta, ma il consumo va guardato in *Settings* → *Billing*.
  Oltre i 2.000 le Actions si fermano fino al mese dopo, a meno di impostare un budget a pagamento;
- l'APK di prova (release *apk-di-prova*, rami `apk` e `apk-pr`) si scarica solo da un browser collegato a GitHub
  con un account che ha accesso al repository;
- la collaborazione con antoniorizzuto49 (e quindi Claude) resta attiva.

Si torna indietro in ogni momento con *Make public*, ma il codice visto mentre era pubblico può essere già stato copiato:
la protezione vera resta la licenza in `LICENSE`.
