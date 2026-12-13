# Accesso con Google e backup su Drive

Dalla 1.11 Quadra può salvare il backup su Google Drive, nello **spazio nascosto dell'app**
(`appDataFolder`): l'utente non lo vede tra i suoi file, Quadra sì, con il suo account. Niente
registrazione e niente server: il telefono parla direttamente con Google. I file sono gli stessi
backup `.finbak` già cifrati sul telefono, quindi Google non può leggerli.

## Permessi chiesti a Google

| Scope | Perché | Classe Google |
| --- | --- | --- |
| `https://www.googleapis.com/auth/drive.appdata` | leggere e scrivere solo i file di Quadra nello spazio nascosto | non sensibile |
| `email` | mostrare in Quadra quale account è collegato (resta sul telefono) | non sensibile |

Con soli scope non sensibili non serve la revisione dell'app da parte di Google
([scope di Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)).

## Cosa fare su Google Cloud Console (una volta)

1. Crea un progetto (es. "Quadra") e attiva **Google Drive API** (API e servizi › Libreria).
2. **Google Auth Platform › Branding**: nome "Quadra", email di assistenza, home page
   `https://antrizz.github.io/quadra/`, informativa `https://antrizz.github.io/quadra/privacy.html`,
   termini `https://antrizz.github.io/quadra/termini.html`.
3. **Pubblico**: tipo "Esterno", stato **In produzione** (in "Test" funziona solo per gli utenti di prova elencati).
4. **Accesso ai dati**: aggiungi `.../auth/drive.appdata` (e `email`, già tra quelli di base).
5. **Client** › Crea client › **Android**: pacchetto `io.github.antrizz.quadra`, SHA-1 della chiave che firma l'app.
   - APK di prova (chiave fissa del repository `android/app/debug-prova.keystore`):
     `3A:E1:54:E2:CF:2E:F9:95:D2:E6:84:A9:43:A9:1E:D3:73:BB:EA:E3`
   - App da Google Play: un secondo client Android con lo SHA-1 di Play Console › Integrità dell'app ›
     Firma dell'app (chiave di firma dell'app, non quella di caricamento).
   Nell'app Android non serve scrivere nessun ID nel codice: Google riconosce pacchetto e firma.
6. **Client** › Crea client › **Applicazione web** (per il sito e per iPhone): origine JavaScript
   `https://antrizz.github.io`. Copia l'ID client (`….apps.googleusercontent.com`) nella variabile del
   repository **GOOGLE_WEB_CLIENT_ID** (Settings › Secrets and variables › Actions › Variables). Senza,
   sul sito il pulsante Google non compare.

## Come funziona in Quadra

- **Creazione del profilo (app Android)**: casella "Backup automatico su Google Drive"; dopo la creazione
  Google chiede account e consenso. Sul sito si collega da Altro › Backup e sicurezza (il browser blocca
  le finestre che non nascono da un tocco).
- **Salvataggio**: ogni modifica si salva subito sul telefono; su Drive parte 30 secondi dopo l'ultima
  modifica e subito quando si esce dall'app o la si blocca. Su Drive: copia corrente (sovrascritta) e una
  copia al giorno, tenute le ultime 7.
- **Ripristino**: "Ripristina da un backup" propone per primi i backup su Drive; poi si scrive la password.
- **Sul sito/iPhone** il permesso di Google dura circa un'ora: poi Quadra chiede un tocco su "Ricollega".
- **Scollega**: Altro › Backup e sicurezza › Scollega (i file su Drive restano), oppure
  [Connessioni dell'account Google](https://myaccount.google.com/connections).

## Play Console › Sicurezza dei dati

Nessuna nuova voce: i backup partono già cifrati dal telefono e vanno nel Drive dell'utente
(eccezioni "crittografia end-to-end" e "caricamento diretto nel cloud dell'utente" della
[guida di Google](https://support.google.com/googleplay/android-developer/answer/10787469)). L'email resta sul telefono.
