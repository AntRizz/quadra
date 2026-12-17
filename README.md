# Quadra · finanza personale e familiare

Quadra è un'app per tenere i conti di casa e della famiglia **senza mandare i propri dati a nessuno**.
Si importano gli estratti conto della banca, Quadra li ordina, li categorizza, calcola budget, scadenze, previsioni e patrimonio.
Tutto resta **sul telefono di chi la usa**, cifrato con la sua password.

> **Documento completo (presentazione con schermate + test e debug): [docs/QUADRA.md](docs/QUADRA.md).** In PDF: `npm run doc:pdf`.

- **Sito (PWA, versione web):** https://antrizz.github.io/quadra/
- **App Android:** stessa app impacchettata con Capacitor, in preparazione per Google Play
- **iPhone e iPad:** il sito aggiunto alla schermata Home da Safari (PWA), con le stesse schermate dell'app Android
- **Versione attuale:** 1.12.0 (vedi `src/version.ts`)
- **Roadmap e diagramma PERT:** [docs/ROADMAP.md](docs/ROADMAP.md)
- **Come lavoriamo** (richieste, issue, rami e PR): [docs/COME-LAVORIAMO.md](docs/COME-LAVORIAMO.md) · **Mappa dei moduli**: [docs/MAPPA-MODULI.md](docs/MAPPA-MODULI.md)
- **Lancio su Google Play** (ordine dei passi, tester, prove, scheda dello store): [docs/lancio-play.md](docs/lancio-play.md)

---

## Indice

1. [Principi](#principi)
2. [Cosa fa](#cosa-fa)
3. [Privacy: nessun dato raccolto](#privacy-nessun-dato-raccolto)
4. [Architettura](#architettura)
5. [Struttura del codice](#struttura-del-codice)
6. [Sviluppo in locale](#sviluppo-in-locale)
7. [Pubblicazione](#pubblicazione)
8. [Installazione sul telefono](#installazione-sul-telefono)
9. [Regole per chi contribuisce](#regole-per-chi-contribuisce)
10. [Limiti noti](#limiti-noti)
11. [Licenza](#licenza)

---

## Principi

| Principio | Cosa significa in pratica |
| --- | --- |
| **Locale prima di tutto** | Nessun server di Quadra, nessun account, nessuna sincronizzazione. Ogni persona usa il proprio telefono e la propria password (Google serve solo, se si vuole, per il backup su Drive). |
| **Nessun dato raccolto** | Quadra non riceve movimenti, saldi, file, statistiche d'uso né crash (sull'app Android gratuita solo l'SDK pubblicitario di Google raccoglie dati tecnici del telefono). Il browser blocca per regola (CSP) ogni connessione verso altri siti. |
| **Funziona offline** | Nell'app Android i file sono dentro l'APK; sul sito un service worker li tiene in cache. |
| **Import da file** | Niente open banking: si caricano CSV, Excel o estratti conto standard scaricati dall'home banking. |
| **Contesto italiano** | IMU, detrazioni 730 sulle categorie, formati delle banche italiane. |
| **Intelligente, ma spiegabile** | Categorie automatiche con regole visibili, previsioni di cassa, avvisi e promemoria. |

## Cosa fa

Le schede in basso sono: **Cruscotto · Movimenti · Importa · Conti · Piano · Altro**.

### Casa e famiglia

- **Cruscotto:** torta con entrate, spese e totale per 1M, 2M, 3M, 5M, 1A; in apertura la liquidità di oggi con la barra libera (verde) e impegnata (rosso) dalle uscite pianificate fino a 1 giorno, 5 giorni, 1, 3, 6 mesi o 1 anno. Si può scegliere su quali conti ragionare: tutto si ricalcola sui conti selezionati.
- **Movimenti:** lista, tabella e calendario; filtri per conto, periodo e categoria; selezione con pressione lunga; etichette, spesa condivisa, scontrino diviso su più categorie, allegati e garanzie.
- **Importa:** CSV (UTF-8 o Windows-1252, separatore riconosciuto da solo), Excel `.xlsx` e i formati standard **CAMT.053, OFX/QFX, QIF, MT940**. Riconoscimento automatico delle colonne, ricordato per ogni conto. Formati provati: Revolut, Satispay, BancoPosta/Postepay, BBVA, PayPal, Scalable Capital e banche tradizionali. Duplicati e giroconti tra i propri conti vengono riconosciuti.
- **Conti:** conti correnti, carte, contanti, buoni pasto e welfare, conti titoli, fondo pensione (aggiornato dal rendiconto annuale), mutui e prestiti con piano di ammortamento, immobili con IMU.
- **Piano:** scadenze e rate con il conto da cui escono (notifiche locali e calendario `.ics`), abbonamenti, affitti e noleggi, budget mensili con riporto, previsione di cassa.
- **Altro:** report del periodo in PDF ed Excel, backup, categorie, regole, tema, feedback.
- **Patrimonio e investimenti:** patrimonio netto nel tempo, titoli con prezzo medio di carico, obiettivi con quota mensile, salvadanai, scenari Monte Carlo e PAC fino a 30 anni.
- **Persone:** prestiti tra persone e chi deve cosa a chi.

> **Tolte nella 1.8.0** (primo rilascio su Google Play più snello): scheda Impresa con fatture, IVA, tasse e campo, aiuto AI, Piano › Spesa, Piano › Insieme e Calcolatori. Il codice si recupera dalla cronologia: vedi [docs/ROADMAP.md](docs/ROADMAP.md#parti-tolte-nella-180).

### Sicurezza e backup

- Nome utente e password (dalla 1.11, al posto del PIN), sblocco con impronta, codice di recupero.
- Backup cifrato in un file `.finbak` (lo stesso formato del salvataggio interno), salvabile sul telefono o condivisibile.
- Backup automatico facoltativo su Google Drive, nello spazio nascosto dell'app, già cifrato ([docs/google-drive.md](docs/google-drive.md)).
- Spia di stato del backup in alto (verde / arancio / rosso).

## Privacy: nessun dato raccolto

Quadra **non raccoglie alcun dato**. Non c'è un backend, non ci sono analytics, non c'è un account.

| Dato | Dove sta | Chi lo vede |
| --- | --- | --- |
| Movimenti, conti, allegati | Database SQLite cifrato sul dispositivo (IndexedDB) | Solo chi conosce la password |
| Backup `.finbak` | Dove lo salva l'utente | Solo chi conosce la password |
| Profilo utente | Nome, avatar e PIN/impronta salvati solo sul telefono, niente email né server | Nessuno |
| Abbonamento | Gestito da Google Play | Google (come per ogni acquisto su Play) |
| Feedback (Altro › Manda un feedback) | Solo il testo che l'utente scrive, più versione dell'app, modello del telefono e misure dello schermo | Chi l'utente sceglie in WhatsApp (o in un'altra app): Quadra non ha server e non invia nulla da sola |

Garanzie tecniche:

- **Content Security Policy** in `index.html`: `connect-src` permette solo l'app stessa più `www.googleapis.com` e `accounts.google.com/gsi/` (accesso Google e Drive); `img-src`, `font-src` e `form-action` non permettono siti esterni. Anche un errore nel codice non può spedire dati altrove.
- **Font inclusi** nell'app (`@fontsource`), nessuna richiesta a Google Fonts.
- **Backup di Android solo cifrato**: nel backup del telefono gestito da Google finisce solo l'archivio già cifrato con il PIN (escludibile dalle impostazioni di Android).
- **WebView senza debug** nelle build di rilascio.

Testi legali: [`public/privacy.html`](public/privacy.html) e [`public/termini.html`](public/termini.html), visibili anche in **Altro › Privacy e note legali**.

> **Pubblicità (dalla 1.7.0).** L'app Android è gratuita con un banner Google AdMob in Panoramica e Conti (consenso GDPR con UMP); l'abbonamento a 0,50 €/mese lo toglie. Sul sito e su iPhone niente pubblicità. I dati finanziari restano solo sul telefono; la libreria di Google raccoglie dati tecnici propri (IP, ID pubblicità), descritti nella privacy policy (punto 6). Finché non ci sono gli ID veri l'app usa gli annunci di prova di Google. Guida completa: [docs/pubblicita-admob.md](docs/pubblicita-admob.md).

## Architettura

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
  PLAY["Google Play<br/>abbonamento"] <-. "solo app Android" .-> UI
```

| Parte | Scelta |
| --- | --- |
| Interfaccia | React 19 + TypeScript + Vite, icone `lucide-react`, font Inter e Source Serif 4 inclusi |
| Database | SQLite in WebAssembly (`sql.js`), tenuto in memoria; schema e migrazioni in `src/db/` |
| Salvataggio | Dopo ogni modifica il database è cifrato (AES-GCM 256, chiave dal PIN con PBKDF2-SHA256, 600.000 iterazioni) e salvato in IndexedDB |
| Importi | Sempre in **centesimi interi**, mai numeri decimali |
| Versione web | PWA installabile, service worker per l'offline, pubblicata su GitHub Pages |
| Versione Android | Stessa app con [Capacitor](https://capacitorjs.com) 8: file dentro l'APK, condivisione e stampa native, notifiche locali, impronta |
| Abbonamento | `cordova-plugin-purchase`, prodotto `quadra_mensile` su Google Play, senza server (verifica sul dispositivo) |

Differenze tra sito e app Android: `src/platform/native.ts`. Differenze per iPhone: `src/platform/ios.ts` e `src/ui/IosShell.tsx`.

| Su Android (app) | Su iPhone (app dalla Home) |
| --- | --- |
| File in Download/Quadra | Pannello "Salva in File" (iCloud Drive o Sul mio iPhone) |
| Calendario .ics con "Apri con" | "Aggiungi al Calendario" (anteprima di iOS, "Aggiungi tutti") |
| Notifiche delle scadenze | Avvisi del Calendario (ogni scadenza esportata ha il suo promemoria): senza server iOS non permette notifiche programmate |
| Sblocco con impronta | Face ID / Touch ID da iOS 18 (passkey con PRF); prima solo PIN |
| Copia automatica nel backup di Google | Nessuna: backup manuale in iCloud Drive |
| "Condividi → Quadra" da altre app | Importa › scegli il file da File |
| Stampa nativa | Stampa di Safari |
| Abbonamento Google Play, pubblicità | Non presenti (come sul sito) |

## Struttura del codice

```text
src/
  crypto/     cifratura (vault.ts), impronta, codice di recupero
  db/         schema SQLite e accesso al database (migrazioni in coda)
  domain/     logica: importi, date, regole, giroconti, report, budget, prestiti,
              investimenti, immobili e IMU, scenari
  import/     lettura dei file, riconoscimento colonne, formati standard
  platform/   Android: abbonamento, backup sul telefono, notifiche, funzioni native
  storage/    IndexedDB
  ui/         schermate React
  version.ts  versione mostrata nell'app (da aumentare a ogni pubblicazione)
tests/        test automatici della logica (Vitest)
public/       icone, manifest PWA, service worker, pagine legali
android/      progetto Android generato da Capacitor (+ PrintPlugin.java)
scripts/      icone, prova su iPhone (WebKit), robot, immagini dello store e del documento completo
docs/         documento completo (QUADRA.md + img/), roadmap, lancio su Play, AdMob, Google Drive
.github/workflows/
  pages.yml   pubblica il sito su GitHub Pages a ogni push su main
  android.yml compila l'APK di prova (e il bundle firmato se ci sono le chiavi)
  iphone.yml  prova l'app con WebKit (Safari) alle misure di iPhone SE, 15 e 15 Pro Max
```

## Sviluppo in locale

Serve **Node.js 22**.

```bash
npm install
npm run dev         # sviluppo su http://localhost:5173
npm test            # test della logica (Vitest)
npm run typecheck   # controllo dei tipi
npm run build       # versione da pubblicare in dist/
```

Per l'app Android serve anche Android Studio (o l'SDK Android) e Java 21:

```bash
npm run android:sync   # build web + copia in android/
npx cap open android   # apre il progetto in Android Studio
npm run android:icons  # rigenera icone e schermate di avvio
npm run ios:icons      # icona e schermate di avvio per iPhone
```

## Pubblicazione

| Cosa | Come |
| --- | --- |
| **Sito** | Ogni push su `main` pubblica `dist/` su **Cloudflare Pages** con `.github/workflows/cloudflare.yml` (attivo quando nei segreti ci sono `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`; Cloudflare riceve solo `dist/`, non il codice) e, finché il repository è pubblico, anche su GitHub Pages con `pages.yml`. Passaggio al repository privato: [docs/repo-privato-cloudflare.md](docs/repo-privato-cloudflare.md). |
| **APK di prova** | `.github/workflows/android.yml` compila un APK debug a ogni modifica. Da `main` va nella pre-release `apk-di-prova` e nel ramo `apk`; da una PR nel ramo `apk-pr`. La chiave di firma di prova è fissa, così l'APK si aggiorna senza disinstallare. |
| **Google Play** | Su `main`, se nei segreti del repository ci sono `QUADRA_KEYSTORE_BASE64` e gli altri dati della chiave di caricamento, il workflow produce anche il bundle firmato `.aab` da caricare in Play Console. |

Prima di ogni pubblicazione: aumentare `APP_VERSION` in `src/version.ts`, far passare `npm test` e `npm run build`.

> Attenzione: cambiare indirizzo del sito (per esempio passando da GitHub Pages ad altro hosting) **non sposta i dati** degli utenti, perché IndexedDB è legato all'indirizzo. Prima di un cambio serve far fare a tutti un backup `.finbak` e il ripristino sul nuovo indirizzo.

## Installazione sul telefono

**App Android (consigliata):** installare l'APK di prova (o, quando sarà pubblicata, l'app da Google Play).

**Sito come app:**

1. Aprire https://antrizz.github.io/quadra/ con Chrome.
2. Menu ⋮ › "Installa app" (o "Aggiungi a schermata Home").
3. Scegliere il PIN. Alla prima apertura una configurazione guidata aiuta a creare i conti.

**iPhone e iPad:**

1. Aprire https://antrizz.github.io/quadra/ con **Safari**.
2. Condividi (quadrato con la freccia) › "Aggiungi alla schermata Home" › Aggiungi.
3. Aprire Quadra **dall'icona** e scegliere il PIN. I dati creati in una scheda di Safari restano lì e non passano all'app dalla Home.

## Regole per chi contribuisce

- **Mai dati reali nel repository:** né estratti conto, né saldi, PIN, nomi di fondi o persone. Nei test si usano solo valori di fantasia.
- **Nessun servizio esterno nuovo** senza aggiornare CSP, privacy policy e questo README.
- Importi sempre in centesimi; date in formato `YYYY-MM-DD`.
- Le modifiche allo schema si aggiungono **in coda** come migrazioni, mai modificando quelle già pubblicate.
- Ogni nuova funzione deve funzionare **offline**.
- Testi dell'interfaccia in italiano semplice; le spiegazioni più tecniche vanno dietro un "?".

## Limiti noti

- Se si dimenticano PIN **e** codice di recupero, i dati non sono recuperabili (by design: nessuno ha una copia).
- Niente sincronizzazione tra dispositivi: per spostare i dati si usa il backup `.finbak`.
- Non legge PDF né il vecchio formato Excel `.xls`.
- Il calcolo dell'IMU usa i dati della visura e l'aliquota inserita: va verificato col proprio comune o commercialista.

## Licenza

Software proprietario: vedi [LICENSE](LICENSE). Il codice è visibile ma non è concessa alcuna licenza d'uso, copia o modifica senza permesso scritto del titolare.
