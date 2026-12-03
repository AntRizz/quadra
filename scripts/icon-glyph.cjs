// Il simbolo di Quadra (dallo schizzo di Anto): cornice a foglia, tre barre, un + e lo zig-zag che sale con la freccia.
// Unica fonte per icone web e Android. Coordinate 0..512, centrato in 256,256, ingombro 296 px. Fondo sempre trasparente.
// D = colore di cornice e barre; A = colore di + e freccia.
const SIZE = 296;
const S = (c, w) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const LINE = 'M160 318L250 262L284 292L356 248M326.6 242.0L356 248M347.9 276.9L356 248';
const FRAME = 'M116 116H316A80 80 0 0 1 396 196V396H196A80 80 0 0 1 116 316Z';
let n = 0;
const glyph = (D, A = D) => {
  const id = `q${n++}`; // la maschera stacca le barre dalla linea che le attraversa
  return (
    `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512"><rect width="512" height="512" fill="#fff"/><path d="${LINE}" ${S('#000', 40)}/></mask></defs>` +
    `<path d="${FRAME}" ${S(D, 16)}/>` +
    `<g mask="url(#${id})"><path d="M190 350V268M250 350V196M310 350V230" ${S(D, 24)}/></g>` +
    `<path d="M306 172H338M322 156V188" ${S(A, 16)}/>` +
    `<path d="${LINE}" ${S(A, 16)}/>`
  );
};
module.exports = { glyph, SIZE, BG: '#f0eee6', INK: '#141413', INK_ARROW: '#d97757' };
