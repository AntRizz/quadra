# Quadra · finanza personale

Web app installabile (PWA) per la gestione delle finanze personali e familiari.
I dati restano **solo sul telefono**, in un database SQLite cifrato con il PIN dell'utente.
Nessun server riceve movimenti, saldi o file della banca.

Stato: **fase 1a** (conti, import da file, categorie e regole, giroconti, cruscotto, backup cifrato).
Piano completo: documento "Web app finanza personale e agricola: analisi e piano".

## Come funziona

| Parte | Scelta |
| --- | --- |
| Interfaccia | React + TypeScript + Vite, installabile come PWA |
| Database | SQLite in WebAssembly (sql.js), tenuto in memoria |
| Salvataggio | Dopo ogni modifica il database viene cifrato (AES-GCM 256, chiave da PIN con PBKDF2-SHA256, 600.000 iterazioni) e salvato in IndexedDB |
| Backup | Lo stesso archivio cifrato, scaricato come file `.finbak` |
| Import | CSV (UTF-8 o Windows-1252, separatore riconosciuto da solo) ed Excel `.xlsx`, letti nel browser |
| Offline | Service worker che tiene in cache i file dell'app |

Struttura del codice:

- `src/crypto/vault.ts` cifratura e formato del file
- `src/db/` schema e accesso al database (le migrazioni si aggiungono in coda)
- `src/domain/` logica: importi in centesimi, date, regole, giroconti, report
- `src/import/` lettura file e riconoscimento automatico delle colonne
- `src/ui/` schermate
- `tests/` test automatici della logica

## Comandi

```bash
npm install
npm run dev       # sviluppo su http://localhost:5173
npm test          # test della logica
npm run build     # versione da pubblicare in dist/
```

## Pubblicazione

`dist/` contiene solo file statici: si può pubblicare su qualsiasi hosting statico in HTTPS.
- `.github/workflows/cloudflare.yml` pubblica su **Cloudflare Pages** (piano gratuito) a ogni push su `main`,
  appena nei segreti del repository ci sono `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`.
  Cloudflare riceve solo `dist/` già testata: non ha accesso al codice. Funziona anche con il repository privato.
- `.github/workflows/pages.yml` pubblica su GitHub Pages finché il repository è pubblico; con il repository privato si salta da solo.

Passaggi per rendere privato il repository senza perdere i dati: [docs/repo-privato-cloudflare.md](docs/repo-privato-cloudflare.md).

## Installazione sul telefono Android

1. Apri l'indirizzo dell'app con Chrome.
2. Menu ⋮ → "Installa app" (o "Aggiungi a schermata Home").
3. Ogni persona usa il proprio telefono e il proprio PIN: i dati non passano tra dispositivi.

## Limiti noti della fase 1a

- Se si dimentica il PIN i dati non sono recuperabili (by design).
- Non legge PDF né il vecchio formato `.xls`.
- I formati di Revolut, BBVA e delle banche tradizionali vanno verificati su file reali; il riconoscimento delle colonne è automatico ma modificabile, e la scelta viene ricordata per ogni conto.

## App Android (Google Play)

L'app Android è la stessa app web impacchettata con [Capacitor](https://capacitorjs.com): i file stanno dentro l'APK,
quindi funziona offline dal primo avvio e non dipende da un sito pubblico.

| Cosa | Dove |
| --- | --- |
| Configurazione | `capacitor.config.ts` (id `io.github.antrizz.quadra`) |
| Progetto Android | `android/` (stampa nativa in `PrintPlugin.java`, backup automatico di Android disattivato) |
| Differenze sito/app | `src/platform/native.ts`: file condivisi con "Condividi" di Android, stampa nativa, niente service worker né impronta |
| Abbonamento | `src/platform/billing.ts` e `src/ui/NativeShell.tsx`: 30 giorni di prova, poi abbonamento `quadra_mensile` su Google Play; se scade, il backup resta esportabile |
| Build | `.github/workflows/android.yml`: APK di prova a ogni modifica; bundle firmato se nei segreti c'è la chiave di caricamento |

Comandi in locale (serve Android Studio o l'SDK Android): `npm run android:sync`, poi `npx cap open android`.
Icone e schermate di avvio si rigenerano con `npm run android:icons`.
