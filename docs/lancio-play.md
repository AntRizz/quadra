# Lancio su Google Play · cosa fare e in che ordine

Preparato il 10/12/2026 per la 1.8.0, aggiornato il 13/12/2026 alla 1.12.0 (password al posto del PIN, backup su Google Drive, liquidità libera, report unico). Le parti burocratiche (account, AdMob, dati del venditore) sono in [pubblicita-admob.md](pubblicita-admob.md); qui c'è il resto: passaggio dei tester, prove, scheda dello store, sito. Fonti verificate il 10/12/2026, da ricontrollare quando si compila la Console perché Google cambia spesso le schermate.

## 1. Ordine consigliato

1. Account Play Console verificato, profilo pagamenti, AdMob con gli ID (vedi `pubblicita-admob.md`).
2. Riempire i segnaposto di `public/privacy.html` e `public/termini.html` (nome, indirizzo, P.IVA, email di assistenza, data) e scrivere l'email anche in `src/platform/support.ts` (`SUPPORT_EMAIL`).
3. Creare l'app in Console con l'ID `io.github.antrizz.quadra`, caricare il bundle `.aab` (artefatto `quadra-release-aab` del workflow Android su `main`).
4. Scheda dello store (punto 4) e dichiarazioni (punto 5).
5. **Test chiuso** con almeno 12 tester per 14 giorni di fila (account personali creati dopo il 13/11/2023): vedi punti 2 e 3.
6. Richiesta di accesso alla produzione dalla Dashboard, poi produzione.

## 2. Passaggio dei tester dall'APK di prova alla versione Play

L'APK di prova (ramo `apk`, release `apk-di-prova`) è firmato con la chiave di prova; la versione di Play è firmata da Google (Play App Signing). Android **non installa un'app sopra un'altra con firma diversa**: prima va disinstallata, e disinstallando si cancellano i dati di Quadra sul telefono ([Google, firma delle app](https://developer.android.com/studio/publish/app-signing)). Il backup `.finbak` invece funziona su entrambe.

Messaggio pronto da mandare ai tester (WhatsApp o email):

> Ciao! Quadra arriva su Google Play. Per passare alla versione dello store serve un minuto:
> 1. Apri Quadra e tocca **Backup** in alto: il file finisce in Download/Quadra. Se vuoi, copialo anche su Google Drive.
> 2. Disinstalla Quadra (tieni premuta l'icona › Disinstalla).
> 3. Apri questo link dal telefono, accetta l'invito al test e installa Quadra da Play: [LINK DEL TEST CHIUSO]
> 4. All'apertura scegli **Ripristina da un file di backup**, prendi il file del punto 1 e inserisci la password (o la password dei backup, se l'avevi impostata). Se il backup è su Google Drive, scegli **Cerca i backup su Google Drive**.
> Importante: resta iscritto al test per almeno 14 giorni, altrimenti Google non ci fa pubblicare. Grazie!

Prima di mandarlo: fare la prova completa su un telefono (backup con l'APK di prova (oggi 1.12.0) → disinstalla → installa da Play → ripristina) e controllare che saldi e movimenti tornino uguali.

## 3. Prove durante il test chiuso: abbonamento e banner

**Tester con licenza.** In Play Console › Impostazioni › Test delle licenze aggiungere gli account Gmail dei tester (e il proprio). Per loro gli acquisti sono di prova e non si paga niente; chi è nel test chiuso ma **non** è tra i tester con licenza paga davvero ([Google, test della fatturazione](https://developer.android.com/google/play/billing/test)). Con le licenze di prova l'abbonamento mensile si rinnova ogni 5 minuti, al massimo 6 volte.

Da provare con l'app scaricata da Play (non con l'APK di prova, che non vede Play Billing):

| Prova | Atteso |
| --- | --- |
| Altro › Quadra senza pubblicità › Togli la pubblicità | Finestra di Google con 0,50 €/mese, pagamento di prova |
| Dopo l'acquisto | Il banner sparisce da Panoramica e Conti |
| Chiudi e riapri l'app senza rete | Niente banner (tolleranza offline di 5 giorni) |
| Disinstalla, reinstalla, "Ho già un abbonamento" | L'abbonamento torna attivo |
| Aspetta 6 rinnovi (circa 30 minuti) o annulla da Play | Il banner ricompare |
| Primo avvio nell'UE | Modulo del consenso di Google; rifiutando, annunci non personalizzati o nessun annuncio |
| Altro › Consenso per la pubblicità | Il modulo si riapre |

**Banner veri e tester.** Il bundle per Play usa gli ID veri: i tester vedono annunci veri. AdMob considera traffico non valido i clic di chi sviluppa o prova l'app, quindi: chiedere ai tester di **non toccare gli annunci**, oppure aggiungere i loro telefoni in AdMob › Impostazioni › Dispositivi di test.

## 4. Scheda dello store

Immagini già pronte in [`docs/store/`](store/) (rifarle con `npm run build && npm run store:assets`, sempre dai dati di esempio):

| File | Uso in Console | Requisito |
| --- | --- | --- |
| `icona-512.png` | Icona dell'app | 512×512, PNG 32 bit, max 1 MB |
| `feature-graphic.jpg` | Grafica in primo piano (obbligatoria) | 1024×500, JPEG o PNG senza trasparenza |
| `01…06-*.jpg` | Screenshot del telefono | da 2 a 8; 9:16, almeno 1080×1920 per le raccomandazioni |

Requisiti: [Google, asset della scheda](https://support.google.com/googleplay/android-developer/answer/9866151).

**Testi (italiano)**

- Nome (max 30): `Quadra: conti e budget di casa`
- Descrizione breve (max 80): `Conti, budget e scadenze di casa. I tuoi dati restano solo sul tuo telefono.`
- Descrizione completa:

```
Quadra mette in ordine i soldi di casa senza mandare i tuoi dati a nessuno: niente account, niente server, tutto resta sul telefono, cifrato con la tua password.

COSA FA
• Importa gli estratti conto della tua banca (PDF, CSV, Excel, CAMT, OFX, QIF, MT940) e li ordina da solo, con categorie automatiche e regole che puoi vedere e cambiare.
• Riconosce i doppioni tra le spese scritte a mano e quelle della banca.
• Liquidità di oggi: quanto è davvero libero e quanto è già impegnato da rate, scadenze e abbonamenti.
• Cruscotto con entrate, spese e totale del periodo in una torta.
• Budget per categoria con previsione di fine mese e riporto dei mesi precedenti.
• Scadenze e rate di mutui e prestiti con promemoria e notifiche, anche nel calendario del telefono; abbonamenti, affitti e noleggi.
• Previsione di cassa per i prossimi mesi.
• Patrimonio nel tempo, investimenti, obiettivi di risparmio, immobili con il calcolo dell'IMU.
• Spese divise con amici e familiari e prestiti tra persone: chi deve cosa a chi.
• Report del periodo in PDF ed Excel; esportazione in CSV e JSON.

PRIVACY PRIMA DI TUTTO
• I tuoi movimenti non escono mai dal telefono.
• Archivio cifrato (AES-256) con la tua password, sblocco con l'impronta.
• Backup cifrato in un file che tieni tu o, se vuoi, su Google Drive (già cifrato: Google non può leggerlo).
• Funziona anche senza connessione.

GRATIS, CON UN BANNER DISCRETO
Quadra è gratuita con un piccolo banner in due schermate. Con l'abbonamento "Quadra senza pubblicità" (0,50 € al mese) il banner sparisce. Il banner è di Google e raccoglie solo dati tecnici del telefono, mai i tuoi dati finanziari.

Quadra non è consulenza finanziaria o fiscale: stime e previsioni sono indicative.
```

- Categoria: **Finanza**. Tag: budget, finanza personale.
- Email di assistenza: quella scelta per le pagine legali. Sito: l'indirizzo del sito (punto 6).

## 5. Dichiarazioni in Console (oltre a quelle di `pubblicita-admob.md`)

- **Paesi e regioni**: solo **Italia** per il primo rilascio (le regole e i formati delle banche sono italiani). Si allarga dopo.
- **Funzioni finanziarie** (obbligatoria per tutte le app): Quadra non offre prestiti, pagamenti né investimenti; la voce giusta è "La mia app non fornisce funzioni finanziarie" oppure, se la Console la propone per le app di gestione del budget, "Altro" ([Google](https://support.google.com/googleplay/android-developer/answer/13849271)). Da scegliere guardando le opzioni del momento.
- **Accesso all'app**: nessun login sui server; nome utente e password li crea l'utente al primo avvio e restano sul telefono (l'accesso con Google serve solo al backup su Drive, facoltativo). Per i revisori: "Al primo avvio tocca *Prima dai un'occhiata con dati di esempio* per vedere tutte le funzioni senza creare un archivio".
- **Classificazione dei contenuti**: questionario IARC, categoria "Utilità / produttività", nessun contenuto sensibile.
- **Pubblico di destinazione**: solo 18+.
- **Sicurezza dei dati**: solo i dati dell'SDK pubblicitario (tabella in `pubblicita-admob.md`). Dalla 1.8.0 non c'è più l'aiuto AI. Il backup su Google Drive (dalla 1.11) è facoltativo, va nel Drive dell'utente ed è cifrato sul telefono prima di partire: da valutare in Console se dichiararlo come dato trasferito (Google considera esclusi i dati cifrati end-to-end), da ricontrollare quando si compila.
- **App governativa / sanitaria / notizie**: no.

## 6. Sito stabile per privacy e app-ads.txt

Il link alla privacy e il sito sviluppatore restano pubblici per tutta la vita dell'app: cambiarli dopo costringe ad aggiornare la scheda e app-ads.txt. Due strade:

| Strada | Costo | Pro | Contro |
| --- | --- | --- | --- |
| Restare su `antrizz.github.io/quadra/` + repo `antrizz.github.io` con `app-ads.txt` | 0 € | già pronta | i termini di GitHub Pages escludono i siti principalmente commerciali; legato al repo pubblico |
| **Dominio proprio** (es. `quadra-app.it`) su Cloudflare Pages (PR #12) | ~10 €/anno il dominio | indirizzo stabile anche se cambia l'hosting; `app-ads.txt` sulla radice; repo privato possibile | da comprare e collegare |

Consiglio: dominio proprio prima della produzione. Il passaggio del sito non tocca l'app Android (i file sono dentro l'APK); chi usa la versione web deve fare backup e ripristino sul nuovo indirizzo (guida `docs/repo-privato-cloudflare.md` della PR #12).

## 7. Dopo il lancio

- **Crash**: Play Console › Android vitals mostra arresti anomali e blocchi raccolti da Google, senza SDK nell'app. Dentro l'app, una schermata in errore offre "Copia il rapporto dell'errore" e "Manda con WhatsApp"; "Segnala un problema" aggiunge gli ultimi errori della sessione. Nessun invio automatico.
- **Valutazioni**: l'app chiede la recensione con la finestra di Google solo dopo 3 settimane e 8 aperture, dopo un backup o un import riuscito, al massimo ogni 4 mesi (`src/platform/review.ts`). Google può non mostrarla.
- **Novità**: a ogni versione aggiornare `NOTES` in `src/ui/WhatsNew.tsx`; si vedono una volta dopo l'aggiornamento e da Altro › Novità della versione.
