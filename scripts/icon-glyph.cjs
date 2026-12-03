// Il simbolo di Quadra: euro a tratto sottile con la punta che sale a freccia (come il piano d'accumulo).
// Unica fonte per icone web e Android. Coordinate 0..512, ingombro circa 272 px.
// D = colore dell'euro, A = colore della freccia.
const SIZE = 272;
const S = (c) => `fill="none" stroke="${c}" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"`;
const glyph = (D, A = D) =>
  `<g transform="translate(-13 12)">` +
  `<path d="M336.8 176.3A104 104 0 1 0 336.8 335.7" ${S(D)}/><path d="M146 232H262M146 282H262" ${S(D)}/>` +
  `<path d="M336.8 176.3L392 121" ${S(A)}/><path d="M346 121H392V167" ${S(A)}/></g>`;
module.exports = { glyph, SIZE, BG: '#f0eee6', DARK: '#141413', ACCENT: '#d97757', LIGHT: '#f0eee6' };
