import { useState } from 'react';

// Tema: chiaro di base, notte calda o "Notte blu" (lo stile del gestionale desktop: blu notte, card scure, numeri colorati).
// La scelta resta solo su questo dispositivo.
export type Theme = 'light' | 'dark' | 'blu';
const KEY = 'quadra-theme';
const BAR: Record<Theme, string> = { light: '#f0eee6', dark: '#1f1e1d', blu: '#111827' };
const ORDER: Theme[] = ['light', 'dark', 'blu'];
const LABEL: Record<Theme, string> = { light: 'Tema chiaro', dark: 'Modalità notte', blu: 'Notte blu' };
const ICON: Record<Theme, string> = { light: '☀️', dark: '🌙', blu: '🌌' };

export function currentTheme(): Theme {
  const t = document.documentElement.dataset.theme;
  return t === 'dark' || t === 'blu' ? t : 'light';
}

export function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[t]);
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* archiviazione non disponibile: vale solo per questa apertura */
  }
}

/** Il pulsante passa al tema successivo: chiaro → notte → notte blu → chiaro. Mostra l'icona del tema in arrivo. */
export function ThemeButton({ className = '' }: { className?: string }) {
  const [t, setT] = useState<Theme>(currentTheme);
  const next = ORDER[(ORDER.indexOf(t) + 1) % ORDER.length];
  return (
    <button
      className={`icon-btn theme-btn ${className}`}
      onClick={() => { applyTheme(next); setT(next); }}
      aria-label={`Passa a: ${LABEL[next]}`}
      title={`Passa a: ${LABEL[next]}`}
    >
      {ICON[next]}
    </button>
  );
}

/** Scelta esplicita del tema (in Altro), con anteprima dei colori. */
export function ThemePicker() {
  const [t, setT] = useState<Theme>(currentTheme);
  return (
    <div className="theme-picker" role="radiogroup" aria-label="Tema">
      {ORDER.map((x) => (
        <button key={x} role="radio" aria-checked={t === x} className={`theme-swatch ${x} ${t === x ? 'on' : ''}`} onClick={() => { applyTheme(x); setT(x); }}>
          <span className="sw" aria-hidden="true"><i /><i /><i /></span>
          <span>{ICON[x]} {LABEL[x]}</span>
        </button>
      ))}
    </div>
  );
}
