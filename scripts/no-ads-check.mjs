// Controlla che un APK non contenga SDK pubblicitari, consenso UMP, acquisti in app o l'ID pubblicità (requisito PUB-01).
// Uso: node scripts/no-ads-check.mjs percorso/app.apk
import { execFileSync } from 'node:child_process';

const apk = process.argv[2];
if (!apk) {
  console.error('Uso: node scripts/no-ads-check.mjs percorso/app.apk');
  process.exit(2);
}
const unzip = (...args) => execFileSync('unzip', args, { maxBuffer: 512 * 1024 * 1024 });
const names = unzip('-Z1', apk).toString().split('\n').filter((n) => /^classes\d*\.dex$/.test(n) || n === 'AndroidManifest.xml');
if (!names.some((n) => n.endsWith('.dex')) || !names.includes('AndroidManifest.xml')) {
  console.error('::error::APK non leggibile: mancano il codice o il manifest.');
  process.exit(2);
}
const FORBIDDEN = [
  'Lcom/google/android/gms/ads/',
  'Lcom/google/android/ump/',
  'Lcom/android/billingclient/',
  'com.google.android.gms.permission.AD_ID',
  'com.google.android.gms.ads.APPLICATION_ID',
  'com.android.vending.BILLING',
];
const found = [];
for (const n of names) {
  const data = unzip('-p', apk, n);
  // il manifest compilato scrive i testi in UTF-16, il codice in UTF-8
  for (const f of FORBIDDEN) if (data.includes(f) || data.includes(Buffer.from(f, 'utf16le'))) found.push(`${f} in ${n}`);
}
if (found.length) {
  console.error(`::error::Il pacchetto contiene ancora parti pubblicitarie o di acquisto: ${found.join(', ')}`);
  process.exit(1);
}
console.log(`Nessun SDK pubblicitario, consenso o acquisto in app (${names.length} file controllati).`);
