// Il simbolo di Quadra, unica fonte per icone web e Android.
// Coordinate 0..512, centrato in 256,256, ingombro circa 268 px (122..390).
// D = colore del tratto principale, A = colore dell'accento (la coda della Q).
const SIZE = 268;
const glyph = (D, A = D) =>
  `<path d="M286.3 334.6A100 100 0 1 1 338 278.2" fill="none" stroke="${D}" stroke-width="44" stroke-linecap="round"/>` +
  `<path d="M296 296L368 368" stroke="${A}" stroke-width="44" stroke-linecap="round"/>`;
module.exports = { glyph, SIZE, BG: '#f0eee6', DARK: '#141413', ACCENT: '#d97757', LIGHT: '#f0eee6' };
