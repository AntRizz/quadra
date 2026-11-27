// Genera icone e schermate di avvio dell'app Android dal disegno di public/icon.svg.
// Uso: node scripts/android-icons.cjs  (serve Playwright con Chromium, già presente nell'ambiente di sviluppo)
const { chromium } = require('playwright');
const { readdirSync, existsSync } = require('node:fs');
const { join } = require('node:path');

const RES = join(__dirname, '..', 'android', 'app', 'src', 'main', 'res');
const BG = '#f0eee6';
// il disegno di icon.svg senza lo sfondo (coordinate 0..512)
const GLYPH = '<rect x="96" y="96" width="320" height="320" rx="56" fill="none" stroke="#141413" stroke-width="28"/><path d="M176 336V256M240 336V208M304 336V280" stroke="#141413" stroke-width="32" stroke-linecap="round"/><circle cx="352" cy="176" r="34" fill="#d97757"/>';

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
// disegno centrato, largo k volte il lato minore
const glyph = (w, h, k) => {
  const s = (Math.min(w, h) * k) / 320;
  return `<g transform="translate(${w / 2} ${h / 2}) scale(${s}) translate(-256 -256)">${GLYPH}</g>`;
};

const jobs = [];
for (const [dir, px] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  const m = join(RES, `mipmap-${dir}`);
  // icona classica: quadrato arrotondato color crema
  jobs.push([join(m, 'ic_launcher.png'), px, px, svg(px, px, `<rect width="${px}" height="${px}" rx="${px * 0.1875}" fill="${BG}"/>${glyph(px, px, 0.625)}`), true]);
  jobs.push([join(m, 'ic_launcher_round.png'), px, px, svg(px, px, `<circle cx="${px / 2}" cy="${px / 2}" r="${px / 2}" fill="${BG}"/>${glyph(px, px, 0.5)}`), true]);
  // icona adattiva: primo piano trasparente nella zona sicura (66 dp su 108)
  const f = (px * 108) / 48;
  jobs.push([join(m, 'ic_launcher_foreground.png'), f, f, svg(f, f, glyph(f, f, 0.5)), true]);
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
  console.log(`${jobs.length} immagini scritte`);
})();
