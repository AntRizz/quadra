import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { isNative } from './platform/native';
import { NativeShell } from './ui/NativeShell';
import '@fontsource-variable/inter';
import '@fontsource-variable/source-serif-4';
import './ui/styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NativeShell>
      <App />
    </NativeShell>
  </StrictMode>,
);

// Service worker: rende l'app installabile e utilizzabile offline (solo in produzione).
if ('serviceWorker' in navigator && import.meta.env.PROD && !isNative()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
