import { useState } from 'react';

// Tema: chiaro di base, notte a scelta. La scelta resta solo su questo telefono.
type Theme = 'light' | 'dark';
const KEY = 'quadra-theme';
const BAR: Record<Theme, string> = { light: '#f0eee6', dark: '#1f1e1d' };

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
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

export function ThemeButton({ className = '' }: { className?: string }) {
  const [t, setT] = useState<Theme>(currentTheme);
  const next: Theme = t === 'dark' ? 'light' : 'dark';
  return (
    <button
      className={`icon-btn theme-btn ${className}`}
      onClick={() => { applyTheme(next); setT(next); }}
      aria-label={next === 'dark' ? 'Modalità notte' : 'Modalità giorno'}
      title={next === 'dark' ? 'Modalità notte' : 'Modalità giorno'}
    >
      {t === 'dark' ? '☀️' : '🌙'}
    </button>
  );
}
