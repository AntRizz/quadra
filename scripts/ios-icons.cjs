// Icona e schermate di avvio per iPhone (app aggiunta alla schermata Home da Safari).
// Stesso simbolo e stessi colori dell'app Android (scripts/icon-glyph.cjs):
// - apple-touch-icon.png 180×180 senza trasparenza (iOS arrotonda da sé gli angoli; le parti trasparenti diventerebbero nere)
// - splash/*.png: fondo crema con il simbolo al centro, come drawable/splash.png di Android, una per misura di iPhone.
// Scrive anche l'elenco dei <link> in index.html, tra i segnaposto <!-- ios-splash --> e <!-- /ios-splash -->.
// Uso: node scripts/ios-icons.cjs  (serve Playwright con Chromium)
const { chromium } = require('playwright');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { glyph: G, SIZE, BG, INK, INK_ARROW } = require('./icon-glyph.cjs');

const ROOT = join(__dirname, '..');
const PUB = join(ROOT, 'public');
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const glyph = (w, h, k) => {
  const s = (Math.min(w, h) * k) / SIZE;
  return `<g transform="translate(${w / 2} ${h / 2}) scale(${s}) translate(-256 -256)">${G(INK, INK_ARROW)}</g>`;
};

// misure in punti (larghezza × altezza) e densità degli iPhone con iOS 15 o successivo
const PHONES = [
  [320, 568, 2], // SE (1ª gen.)
  [375, 667, 2], // SE 2ª e 3ª gen., 6s, 7, 8
  [414, 736, 3], // 6s/7/8 Plus
  [375, 812, 3], // X, XS, 11 Pro, 12 mini, 13 mini
  [414, 896, 2], // XR, 11
  [414, 896, 3], // XS Max, 11 Pro Max
  [390, 844, 3], // 12, 12 Pro, 13, 13 Pro, 14, 16e
  [428, 926, 3], // 12/13 Pro Max, 14 Plus
  [393, 852, 3], // 14 Pro, 15, 15 Pro, 16
  [430, 932, 3], // 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  [402, 874, 3], // 16 Pro, 17, 17 Pro
  [420, 912, 3], // Air
  [440, 956, 3], // 16 Pro Max, 17 Pro Max
];

(async () => {
  mkdirSync(join(PUB, 'splash'), { recursive: true });
  const jobs = [[join(PUB, 'apple-touch-icon.png'), 180, 180, svg(180, 180, `<rect width="180" height="180" fill="${BG}"/>${glyph(180, 180, 0.625)}`)]];
  const links = [];
  for (const [w, h, r] of PHONES) {
    const pw = w * r, ph = h * r;
    const name = `splash/iphone-${pw}x${ph}.png`;
    jobs.push([join(PUB, name), pw, ph, svg(pw, ph, `<rect width="${pw}" height="${ph}" fill="${BG}"/>${glyph(pw, ph, 0.28)}`)]);
    links.push(`    <link rel="apple-touch-startup-image" href="./${name}" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)" />`);
  }
  const b = await chromium.launch();
  const p = await b.newPage({ deviceScaleFactor: 1 });
  for (const [file, w, h, body] of jobs) {
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(`<html><body style="margin:0">${body}</body></html>`);
    await p.screenshot({ path: file, clip: { x: 0, y: 0, width: w, height: h } });
  }
  await b.close();
  const html = join(ROOT, 'index.html');
  const src = readFileSync(html, 'utf8');
  const out = src.replace(/(<!-- ios-splash -->\n)[\s\S]*?(\s*<!-- \/ios-splash -->)/, `$1${links.join('\n')}$2`);
  if (out === src && !src.includes(links[0])) throw new Error('index.html: segnaposto ios-splash non trovati');
  writeFileSync(html, out);
  console.log(`${jobs.length} immagini scritte`);
})();
