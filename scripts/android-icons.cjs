// Genera tutte le icone (Android, PWA, favicon) e le schermate di avvio dal simbolo in scripts/icon-glyph.cjs.
// Uso: node scripts/android-icons.cjs  (serve Playwright con Chromium, già presente nell'ambiente di sviluppo)
const { chromium } = require('playwright');
const { readdirSync, existsSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { glyph: G, SIZE, BG, DARK, ACCENT, LIGHT } = require('./icon-glyph.cjs');

const ROOT = join(__dirname, '..');
const RES = join(ROOT, 'android', 'app', 'src', 'main', 'res');
const PUB = join(ROOT, 'public');

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
// simbolo centrato, largo k volte il lato minore
const glyph = (w, h, k, D = DARK, A = ACCENT) => {
  const s = (Math.min(w, h) * k) / SIZE;
  return `<g transform="translate(${w / 2} ${h / 2}) scale(${s}) translate(-256 -256)">${G(D, A)}</g>`;
};

// favicon: solo il simbolo, chiaro sulle barre scure del browser
writeFileSync(
  join(PUB, 'icon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><style>.d{stroke:${DARK}}@media (prefers-color-scheme:dark){.d{stroke:${LIGHT}}}</style>` +
    `<g transform="translate(256 256) scale(${492 / SIZE}) translate(-256 -256)">${G(DARK, ACCENT).replaceAll(`stroke="${DARK}"`, `class="d" stroke="${DARK}"`)}</g></svg>\n`,
);

const jobs = [];
// PWA: icone "any" (simbolo su cerchio crema) e "maskable" (fondo pieno, simbolo nella zona sicura)
for (const px of [192, 512]) {
  jobs.push([join(PUB, `icon-${px}.png`), px, px, svg(px, px, `<circle cx="${px / 2}" cy="${px / 2}" r="${px / 2}" fill="${BG}"/>${glyph(px, px, 0.56)}`), true]);
}
jobs.push([join(PUB, 'icon-maskable-512.png'), 512, 512, svg(512, 512, `<rect width="512" height="512" fill="${BG}"/>${glyph(512, 512, 0.46)}`), false]);

for (const [dir, px] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  const m = join(RES, `mipmap-${dir}`);
  // icone per Android < 8: simbolo su cerchio crema
  jobs.push([join(m, 'ic_launcher.png'), px, px, svg(px, px, `<circle cx="${px / 2}" cy="${px / 2}" r="${px / 2}" fill="${BG}"/>${glyph(px, px, 0.56)}`), true]);
  jobs.push([join(m, 'ic_launcher_round.png'), px, px, svg(px, px, `<circle cx="${px / 2}" cy="${px / 2}" r="${px / 2}" fill="${BG}"/>${glyph(px, px, 0.56)}`), true]);
  // icona adattiva (108 dp): primo piano trasparente con il solo simbolo nella zona sicura (66 dp)
  const f = (px * 108) / 48;
  jobs.push([join(m, 'ic_launcher_foreground.png'), f, f, svg(f, f, glyph(f, f, 0.48)), true]);
  // icona a tema (Android 13+): conta solo la forma, il colore lo sceglie il telefono
  jobs.push([join(m, 'ic_launcher_monochrome.png'), f, f, svg(f, f, glyph(f, f, 0.48, '#ffffff', '#ffffff')), true]);
}
for (const d of readdirSync(RES).filter((d) => d.startsWith('drawable'))) {
  const file = join(RES, d, 'splash.png');
  if (!existsSync(file)) continue;
  jobs.push([file, null, null, null, false]);
}

(async () => {
  const { imageSize } = await import('./png-size.mjs');
  const b = await chromium.launch();
  const p = await b.newPage({ deviceScaleFactor: 1 });
  for (let [file, w, h, body, transparent] of jobs) {
    if (!body) {
      [w, h] = imageSize(file);
      body = svg(w, h, `<rect width="${w}" height="${h}" fill="${BG}"/>${glyph(w, h, 0.24)}`);
    }
    await p.setViewportSize({ width: Math.round(w), height: Math.round(h) });
    await p.setContent(`<html><body style="margin:0;background:transparent">${body}</body></html>`);
    await p.screenshot({ path: file, omitBackground: transparent, clip: { x: 0, y: 0, width: Math.round(w), height: Math.round(h) } });
  }
  await b.close();
  console.log(`${jobs.length} immagini scritte + icon.svg`);
})();
