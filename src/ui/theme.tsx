import { useState, type ReactNode } from 'react';
import { Moon, Sun } from 'lucide-react';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { isNative } from '../platform/native';

// Due soli aspetti, con la palette Pantone: chiaro (crema) e scuro (blu notte). La scelta resta su questo dispositivo.
// Chi aveva "Notte blu" passa allo scuro.
export type Theme = 'light' | 'dark';
const KEY = 'quadra-theme';
const BAR: Record<Theme, string> = { light: '#f6f1e8', dark: '#131a26' };
const ORDER: Theme[] = ['light', 'dark'];
const LABEL: Record<Theme, string> = { light: 'Chiaro', dark: 'Scuro' };
const ICON: Record<Theme, ReactNode> = { light: <Sun size={20} strokeWidth={1.7} aria-hidden="true" />, dark: <Moon size={20} strokeWidth={1.7} aria-hidden="true" /> };

/** App Android: ora e batteria seguono il tema dell'app, non quello del telefono. */
export function syncSystemBars(t: Theme = currentTheme()) {
  if (!isNative()) return;
  void SystemBars.setStyle({ style: t === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
}

export function currentTheme(): Theme {
  const t = document.documentElement.dataset.theme;
  return t === 'dark' || t === 'blu' ? 'dark' : 'light';
}

export function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[t]);
  syncSystemBars(t);
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* archiviazione non disponibile: vale solo per questa apertura */
  }
}

/** Il pulsante passa dal chiaro allo scuro e viceversa. Mostra l'icona del tema in arrivo. */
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
          <span className="ic-text">{ICON[x]} {LABEL[x]}</span>
        </button>
      ))}
    </div>
  );
}
