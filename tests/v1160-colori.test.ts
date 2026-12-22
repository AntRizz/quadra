import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, EXTRA_CATEGORIES } from '../src/domain/categories';
import { NO_GROUP, groupColor, plannedCategory } from '../src/domain/groupColors';

const groups = (kind: string) => [...new Set([...DEFAULT_CATEGORIES, ...EXTRA_CATEGORIES].filter((g) => g.kind === kind).map((g) => g.name))];

describe('colore dei gruppi di categorie', () => {
  it('ogni gruppo di partenza ha un colore suo, diverso dagli altri della stessa torta', () => {
    for (const kind of ['uscita', 'entrata']) {
      const colors = groups(kind).map((g) => groupColor(g).hex);
      expect(new Set(colors).size).toBe(colors.length);
      expect(colors).not.toContain(NO_GROUP.hex);
    }
  });

  it('il colore del report PDF è lo stesso del tema chiaro', () => {
    const light = readFileSync('src/ui/styles.css', 'utf8').split(":root[data-theme='dark']")[0];
    for (const g of [...groups('uscita'), ...groups('entrata')]) {
      const c = groupColor(g);
      const name = /var\(--([\w-]+)\)/.exec(c.css)![1];
      expect(light).toContain(`--${name}: ${c.hex}`);
    }
  });

  it('un gruppo creato a mano ha sempre lo stesso colore; senza categoria è grigio', () => {
    expect(groupColor('Barca a vela')).toEqual(groupColor('Barca a vela'));
    expect(groupColor('Barca a vela')).not.toEqual(NO_GROUP);
    expect(groupColor('constructor').hex).toMatch(/^#/);
    expect(groupColor(null)).toEqual(NO_GROUP);
  });

  it('riconosce la categoria di una scadenza dal titolo', () => {
    expect(plannedCategory('Mutuo casa: rata 38/300')).toEqual({ group: 'Casa', name: 'Mutuo' });
    expect(plannedCategory('TARI')?.name).toBe('TARI');
    expect(plannedCategory('Assicurazione auto')?.group).toBe('Assicurazioni');
    expect(plannedCategory('Cena con Lucia')).toBeNull();
  });
});
