// Il simbolo di Quadra: quadrato sottile, tre barre, un + e la freccia che sale attraversando le barre.
// Unica fonte per icone web e Android. Coordinate 0..512, centrato in 256,256, ingombro 296 px.
// D = colore di quadrato, barre e +; A = colore della freccia. Fondo sempre trasparente.
const SIZE = 296;
const S = (c, w) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
// freccia: asta da (168,344) a (314,232) e punta a due bracci
const ARROW = 'M168 344L314 232M282.3 228L314 232M309.6 263.7L314 232';
let n = 0;
const glyph = (D, A = D) => {
  const id = `q${n++}`; // la maschera stacca le barre dalla freccia che le attraversa
  return (
    `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512"><rect width="512" height="512" fill="#fff"/><path d="${ARROW}" ${S('#000', 38)}/></mask></defs>` +
    `<rect x="116" y="116" width="280" height="280" rx="56" ${S(D, 16)}/>` +
    `<g mask="url(#${id})"><path d="M188 350V292M224 350V262M260 350V240" ${S(D, 24)}/></g>` +
    `<path d="M322 174H354M338 158V190" ${S(D, 16)}/>` +
    `<path d="${ARROW}" ${S(A, 16)}/>`
  );
};
// colori dell'icona: tutto terracotta, leggibile su sfondi chiari e scuri
module.exports = { glyph, SIZE, BG: '#f0eee6', INK: '#d97757', INK_ARROW: '#d97757' };
