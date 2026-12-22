// Genera tutte le icone (Android, PWA, favicon) e le schermate di avvio dal simbolo in scripts/icon-glyph.cjs.
// Stile dell'icona originale: simbolo su fondo crema. Con le icone a tema (Android 13+) il telefono usa il livello
// monocromatico e ci mette il suo colore e il suo fondo.
// Uso: node scripts/android-icons.cjs  (serve Playwright con Chromium, già presente nell'ambiente di sviluppo)
const { chromium } = require('playwright');
const { readdirSync, existsSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { glyph: G, SIZE, BG, INK, INK_ARROW } = require('./icon-glyph.cjs');

const ROOT = join(__dirname, '..');
const RES = join(ROOT, 'android', 'app', 'src', 'main', 'res');
const PUB = join(ROOT, 'public');

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
// simbolo centrato, largo k volte il lato minore
const glyph = (w, h, k, D = INK, A = INK_ARROW) => {
  const s = (Math.min(w, h) * k) / SIZE;
  return `<g transform="translate(${w / 2} ${h / 2}) scale(${s}) translate(-256 -256)">${G(D, A)}</g>`;
};
// icona "piena": quadrato arrotondato crema con il simbolo, come l'icona originale
const tile = (px) => `<rect width="${px}" height="${px}" rx="${px * 0.1875}" fill="${BG}"/>${glyph(px, px, 0.7)}`;

writeFileSync(join(PUB, 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${tile(512)}</svg>\n`);

const jobs = [];
for (const px of [192, 512]) jobs.push([join(PUB, `icon-${px}.png`), px, px, svg(px, px, tile(px)), true]);
// maskable: fondo pieno, simbolo nella zona sicura
jobs.push([join(PUB, 'icon-maskable-512.png'), 512, 512, svg(512, 512, `<rect width="512" height="512" fill="${BG}"/>${glyph(512, 512, 0.625)}`), false]);

for (const [dir, px] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  const m = join(RES, `mipmap-${dir}`);
  // icone per Android < 8
  jobs.push([join(m, 'ic_launcher.png'), px, px, svg(px, px, tile(px)), true]);
  jobs.push([join(m, 'ic_launcher_round.png'), px, px, svg(px, px, `<circle cx="${px / 2}" cy="${px / 2}" r="${px / 2}" fill="${BG}"/>${glyph(px, px, 0.65)}`), true]);
  // icona adattiva (108 dp): primo piano trasparente col simbolo nella zona sicura, fondo crema da values/ic_launcher_background
  const f = (px * 108) / 48;
  jobs.push([join(m, 'ic_launcher_foreground.png'), f, f, svg(f, f, glyph(f, f, 0.5)), true]);
  // icona a tema: conta solo la forma, il colore lo sceglie il telefono
  jobs.push([join(m, 'ic_launcher_monochrome.png'), f, f, svg(f, f, glyph(f, f, 0.5, '#ffffff', '#ffffff')), true]);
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
      body = svg(w, h, `<rect width="${w}" height="${h}" fill="${BG}"/>${glyph(w, h, 0.28)}`);
    }
    await p.setViewportSize({ width: Math.round(w), height: Math.round(h) });
    await p.setContent(`<html><body style="margin:0;background:transparent">${body}</body></html>`);
    await p.screenshot({ path: file, omitBackground: transparent, clip: { x: 0, y: 0, width: Math.round(w), height: Math.round(h) } });
  }
  await b.close();
  console.log(`${jobs.length} immagini scritte + icon.svg`);
})();
