import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Il service worker deve avere in cache TUTTI i file della versione che installa (JS, CSS, motore SQLite),
 * altrimenti dopo un aggiornamento l'app aperta senza rete trova la nuova pagina ma non il suo codice.
 * Alla fine della build scrive in dist/sw.js l'elenco dei file e una versione della cache legata al contenuto.
 */
function precacheList(): Plugin {
  let files: string[] = [];
  let outDir = 'dist';
  return {
    name: 'quadra-precache',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    generateBundle(_opts, bundle) {
      // i caratteri per alfabeti non latini si scaricano solo se servono
      files = Object.keys(bundle).filter((f) => !/(cyrillic|greek|vietnamese)/.test(f) && !f.endsWith('.map')).sort();
    },
    closeBundle() {
      const path = join(outDir, 'sw.js');
      const src = readFileSync(path, 'utf8');
      const list = ['./', './index.html', './manifest.webmanifest', './icon-192.png', ...files.filter((f) => f !== 'index.html').map((f) => `./${f}`)];
      const version = createHash('sha256').update(list.join('\n')).digest('hex').slice(0, 10);
      const out = src
        .replace(/const CACHE = '[^']*';/, `const CACHE = 'quadra-${version}';`)
        .replace(/const PRECACHE = \[[^\]]*\];/, `const PRECACHE = ${JSON.stringify(list)};`);
      if (out === src) throw new Error('sw.js: segnaposto CACHE/PRECACHE non trovati');
      writeFileSync(path, out);
    },
  };
}

// base relativa: l'app funziona anche se pubblicata in una sottocartella (es. GitHub Pages)
export default defineConfig({
  base: './',
  plugins: [react(), precacheList()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
