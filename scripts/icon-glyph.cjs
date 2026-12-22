// Il simbolo di Quadra: tre barre a forma di foglia che crescono e la freccia che sale sopra di loro.
// Viene dallo schizzo di Anto (foglia, tre barre, zig-zag con freccia), ridotto a quello che si legge anche a 32 px.
// Unica fonte per icone web e Android. Coordinate 0..512, centrato in 256,256. D = barre; A = freccia.
const SIZE = 320;
const R = 46; // angoli tondi della foglia (alto a destra, basso a sinistra)
const r = 10; // gli altri due angoli
const leaf = (x, y, w, h, c) =>
  `<path d="M${x + r} ${y}H${x + w - R}A${R} ${R} 0 0 1 ${x + w} ${y + R}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + R}A${R} ${R} 0 0 1 ${x} ${y + h - R}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z" fill="${c}"/>`;
const ARROW = 'M140 256L216 190L272 222L368 128M306 124H372V190';
const glyph = (D, A = D) =>
  leaf(126, 320, 80, 82, D) + leaf(220, 278, 80, 124, D) + leaf(314, 230, 80, 172, D) +
  `<path d="${ARROW}" fill="none" stroke="${A}" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>`;
module.exports = { glyph, SIZE, BG: '#f0eee6', INK: '#141413', INK_ARROW: '#d97757' };
