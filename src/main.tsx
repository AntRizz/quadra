import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { isNative } from './platform/native';
import { NativeShell } from './ui/NativeShell';
import { IosShell } from './ui/IosShell';
import { watchKeyboard } from './platform/ios';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { watchErrors } from './platform/support';
import { syncSystemBars } from './ui/theme';
import './ui/fonts.css';
import './ui/styles.css';

watchKeyboard();
watchErrors();
syncSystemBars();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NativeShell>
      <IosShell>
        <ErrorBoundary where="app" full>
          <App />
        </ErrorBoundary>
      </IosShell>
    </NativeShell>
  </StrictMode>,
);

// Service worker: rende l'app installabile e utilizzabile offline (solo in produzione).
if ('serviceWorker' in navigator && import.meta.env.PROD && !isNative()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
