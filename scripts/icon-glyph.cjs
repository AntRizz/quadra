// Il simbolo di Quadra (quaderno aperto con i segni della calcolatrice), unica fonte per icone web e Android.
// Coordinate 0..512, centrato in 256,256, ingombro circa 280 px.
// D = colore del quaderno, A = colore dei segni + − × =.
const SIZE = 280;
const S = (c, w) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const glyph = (D, A = D) =>
  `<path d="M256 164C222 142 176 138 128 146V360C176 352 222 356 256 378C290 356 336 352 384 360V146C336 138 290 142 256 164Z" ${S(D, 24)}/>` +
  `<path d="M256 164V378" ${S(D, 20)}/>` +
  `<path d="M168 220H216M192 196V244" ${S(A, 20)}/><path d="M296 220H344" ${S(A, 20)}/>` +
  `<path d="M174 282L210 318M210 282L174 318" ${S(A, 20)}/><path d="M296 290H344M296 314H344" ${S(A, 20)}/>`;
module.exports = { glyph, SIZE, BG: '#f0eee6', DARK: '#141413', ACCENT: '#d97757', LIGHT: '#f0eee6' };
