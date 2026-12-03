// Il simbolo di Quadra: cornice a foglia, tre barre simmetriche, un + e un punto, lo zig-zag che sale con la freccia.
// Stile dell'icona originale: tratti spessi su fondo crema. Unica fonte per icone web e Android.
// Coordinate 0..512, centrato in 256,256, ingombro 320 px. D = cornice e barre; A = +, punto e freccia.
const SIZE = 320;
const S = (c, w) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const SHAFT = 'M166 336L226 282L286 326L360 244';
const LINE = SHAFT + 'M332 245.6L360 244M361.3 272L360 244';
const FRAME = 'M110 110H312A90 90 0 0 1 402 200V402H200A90 90 0 0 1 110 312Z';
let n = 0;
const glyph = (D, A = D) => {
  const id = `q${n++}`; // la maschera stacca le barre dalla linea che le attraversa
  return (
    `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512"><rect width="512" height="512" fill="#fff"/><path d="${SHAFT}" ${S('#000', 46)}/></mask></defs>` +
    `<path d="${FRAME}" ${S(D, 28)}/>` +
    `<g mask="url(#${id})"><path d="M196 350V270M256 350V200M316 350V270" ${S(D, 34)}/></g>` +
    `<path d="M152 172H188M170 154V190" ${S(A, 22)}/><circle cx="342" cy="172" r="21" fill="${A}"/>` +
    `<path d="${LINE}" ${S(A, 22)}/>`
  );
};
module.exports = { glyph, SIZE, BG: '#f0eee6', INK: '#141413', INK_ARROW: '#d97757' };
