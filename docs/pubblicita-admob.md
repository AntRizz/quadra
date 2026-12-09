# Pubblicità con Google AdMob

Modello deciso il 09/12/2026: **l'app Android è gratuita con un banner discreto**; l'abbonamento `quadra_mensile` (0,50 €/mese) lo toglie. Nessun blocco a fine prova. Sul sito e su iPhone niente pubblicità.

## Cosa fa già l'app (dalla 1.7.0)

- Un solo banner adattivo in fondo a **Panoramica** e **Conti**, sopra la barra in basso. Mai su PIN, configurazione, import, inserimento, backup, fogli o finestre aperte, dati di esempio. Mai a schermo intero.
- Agli abbonati niente banner (e niente banner mentre Google Play controlla l'abbonamento, per non farlo lampeggiare).
- **Consenso GDPR (UMP)** chiesto da Google al primo banner; si riapre da **Altro › Consenso per la pubblicità**. Senza consenso valido l'SDK non chiede annunci.
- **Altro › Quadra senza pubblicità**: abbonati, ripristina, gestisci.
- Codice: `src/platform/ads.ts` (banner e consenso), `src/ui/NativeShell.tsx` (`AdFreeCard`), `android/app/build.gradle` (ID app nel manifest).

## Gli ID: di prova finché non ci sono quelli veri

| Dove | Senza ID veri | Con ID veri |
| --- | --- | --- |
| APK di prova (ramo `apk`, `apk-pr`, release `apk-di-prova`) | annunci di prova di Google ("Test Ad") | **sempre** annunci di prova: i tester non toccano annunci veri (Google li considera traffico non valido) |
| Bundle firmato per Google Play | annunci di prova | annunci veri |

Gli ID veri arrivano da due **variabili** del repository (non segreti: l'ID app finisce comunque dentro l'APK):

- `ADMOB_APP_ID` = ID app, forma `ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY` (con la **tilde**)
- `ADMOB_BANNER_ID` = ID dell'unità banner, forma `ca-app-pub-XXXXXXXXXXXXXXXX/ZZZZZZZZZZ` (con la **barra**)

`scripts/admob-check.mjs` ferma la build se ne manca uno, se la forma è sbagliata o se vengono da account diversi.

## Cosa deve fare Anto (in ordine)

1. **Account AdMob** su [admob.google.com](https://admob.google.com) con l'account Google che userai per Play. Completa profilo pagamenti e dati fiscali (Google chiede i dati del venditore come per Play).
2. **Aggiungi l'app**: Android, nome "Quadra". Se non è ancora su Play rispondi "non ancora pubblicata": la colleghi dopo dalla scheda dell'app. Copia l'**ID app** (quello con la tilde).
3. **Crea un'unità pubblicitaria** di tipo **Banner**, nome "Banner Quadra". Copia l'**ID unità** (quello con la barra).
4. **Privacy e messaggi › GDPR**: crea un messaggio per Quadra (lingua italiano, link alla privacy `https://antrizz.github.io/quadra/privacy.html`), scegli i partner pubblicitari (vanno bene quelli proposti) e **pubblicalo**. Senza questo messaggio nello Spazio economico europeo gli annunci non partono.
5. **Variabili su GitHub** (solo l'account proprietario AntRizz può farlo): repository `AntRizz/quadra` › Settings › Secrets and variables › Actions › scheda **Variables** › New repository variable: `ADMOB_APP_ID` e `ADMOB_BANNER_ID`. In alternativa manda i due ID a Claude, che li scrive in una PR (non sono segreti).
6. **app-ads.txt** (vedi sotto).
7. **Play Console** (vedi sotto), poi carica il bundle firmato.

## app-ads.txt

AdMob controlla il file sulla **radice** del sito sviluppatore indicato nella scheda Play, ignorando le sottocartelle ([guida Google](https://support.google.com/admob/answer/9363762)). Con il sito `https://antrizz.github.io/quadra/` il file va in **`https://antrizz.github.io/app-ads.txt`**, che il repo `quadra` non può servire. Serve un secondo repository pubblico di AntRizz chiamato esattamente `antrizz.github.io` (Pages da ramo `main`) con un solo file `app-ads.txt`:

```
google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0
```

`pub-XXXXXXXXXXXXXXXX` è il tuo ID editore (le 16 cifre dell'ID app, oppure AdMob › Impostazioni › Info account). Se poi il sito passa su Cloudflare o su un dominio tuo (PR #12), il file va sulla radice di quel dominio e il sito sviluppatore su Play va aggiornato. Senza app-ads.txt gli annunci partono lo stesso, ma AdMob segnala l'app e può limitare le richieste.

## Play Console

- **Contenuti dell'app › Annunci**: "Sì, la mia app contiene annunci".
- **Contenuti dell'app › ID pubblicità**: "Sì, l'app usa l'ID pubblicità", scopi: Pubblicità o marketing, Analisi, Prevenzione delle frodi e sicurezza. Il permesso `AD_ID` è nel manifest dalla 1.7.0: dichiarazione e manifest devono combaciare.
- **Pubblico di destinazione**: solo **18 anni e più** (evita le regole Famiglie sugli annunci).
- **Sicurezza dei dati**: Quadra di suo non raccoglie dati; vanno dichiarati quelli dell'SDK Google Mobile Ads ([elenco ufficiale](https://developers.google.com/admob/android/privacy/play-data-disclosure), da ricontrollare quando compili, perché cambia con le versioni dell'SDK):

  | Categoria Play | Tipo | Raccolto | Condiviso | Scopi |
  | --- | --- | --- | --- | --- |
  | Posizione | Posizione approssimativa (dall'indirizzo IP) | Sì | Sì | Pubblicità, Analisi, Prevenzione frodi |
  | Attività nelle app | Interazioni con l'app | Sì | Sì | Pubblicità, Analisi, Prevenzione frodi |
  | Informazioni e prestazioni dell'app | Log degli arresti anomali, Diagnostica | Sì | Sì | Analisi, Prevenzione frodi |
  | ID dispositivo o altri ID | ID dispositivo o altri ID | Sì | Sì | Pubblicità, Analisi, Prevenzione frodi |

  Dati criptati in transito: **Sì**. Raccolta obbligatoria (nella versione gratuita). Dati finanziari, foto, file, contatti: **non** raccolti (restano sul telefono). Se si usa l'aiuto AI facoltativo valgono le note del punto 3-bis della privacy.
- **Prodotti in-app › Abbonamenti**: `quadra_mensile`, 0,50 €/mese, nome "Quadra senza pubblicità". La prova gratuita, se la vuoi, si imposta qui (in app non c'è più).
- **Norme sulla privacy**: `https://antrizz.github.io/quadra/privacy.html` (riempire prima i segnaposto: nome, indirizzo, P.IVA, email, data).

## Prova sul telefono

L'APK di prova mostra un banner con la scritta **"Test Ad"** in Panoramica e Conti. Il modulo del consenso compare solo quando l'account AdMob ha il messaggio GDPR pubblicato (passo 4): con gli ID di prova di Google di solito non si vede.
