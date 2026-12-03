// Il simbolo di Quadra (dallo schizzo di Anto): cornice a foglia, tre barre, un + in alto a sinistra, un punto in alto a destra e lo zig-zag che sale con la freccia.
// Unica fonte per icone web e Android. Coordinate 0..512, centrato in 256,256, ingombro 296 px. Fondo sempre trasparente.
// D = colore di cornice e barre; A = colore di +, punto e freccia.
const SIZE = 296;
const S = (c, w) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const SHAFT = 'M164 322L226 266L286 310L358 238';
const LINE = SHAFT + 'M336.0 238.8L358 238M357.2 260.0L358 238';
const FRAME = 'M116 116H316A80 80 0 0 1 396 196V396H196A80 80 0 0 1 116 316Z';
let n = 0;
const glyph = (D, A = D) => {
  const id = `q${n++}`; // la maschera stacca le barre dalla linea che le attraversa
  return (
    `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512"><rect width="512" height="512" fill="#fff"/><path d="${SHAFT}" ${S('#000', 34)}/></mask></defs>` +
    `<path d="${FRAME}" ${S(D, 16)}/>` +
    `<g mask="url(#${id})"><path d="M196 350V258M256 350V196M316 350V258" ${S(D, 24)}/></g>` +
    `<path d="M150 168H190M170 148V188" ${S(A, 16)}/><circle cx="342" cy="168" r="17" fill="${A}"/>` +
    `<path d="${LINE}" ${S(A, 16)}/>`
  );
};
module.exports = { glyph, SIZE, BG: '#f0eee6', INK: '#141413', INK_ARROW: '#d97757' };
