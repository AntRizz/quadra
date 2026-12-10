// Controlla gli ID AdMob prima del bundle per Google Play (variabili ADMOB_APP_ID e VITE_ADMOB_BANNER_ID).
// Nessuno dei due: bundle con annunci di prova (va bene per il test chiuso, non rende nulla).
// Solo uno, formato sbagliato o account diversi: errore, per non pubblicare un'app con ID che non combaciano.
const app = (process.env.ADMOB_APP_ID ?? '').trim();
const banner = (process.env.VITE_ADMOB_BANNER_ID ?? '').trim();
const fail = (m) => {
  console.error(`::error::${m} Vedi docs/pubblicita-admob.md.`);
  process.exit(1);
};
if (!app && !banner) {
  console.log('ID AdMob non impostati: il bundle usa gli annunci DI PROVA di Google.');
  process.exit(0);
}
if (!app || !banner) fail('Serve sia ADMOB_APP_ID sia ADMOB_BANNER_ID (variabili del repository).');
const a = /^ca-app-pub-(\d{16})~\d{10}$/.exec(app);
const b = /^ca-app-pub-(\d{16})\/\d{10}$/.exec(banner);
if (!a) fail(`ADMOB_APP_ID non valido (atteso ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY, con la tilde).`);
if (!b) fail(`ADMOB_BANNER_ID non valido (atteso ca-app-pub-XXXXXXXXXXXXXXXX/ZZZZZZZZZZ, con la barra).`);
if (a[1] !== b[1]) fail('ID app e ID banner vengono da account AdMob diversi.');
if (a[1] === '3940256099942544') console.log('Attenzione: sono gli ID di prova di Google.');
else console.log(`ID AdMob veri impostati (editore pub-${a[1]}).`);
