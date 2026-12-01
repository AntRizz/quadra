import type { CapacitorConfig } from '@capacitor/cli';

// App Android: i file dell'app stanno dentro l'APK (dist/), nessun sito da cui dipendere.
const config: CapacitorConfig = {
  appId: 'io.github.antrizz.quadra',
  appName: 'Quadra',
  webDir: 'dist',
  android: {
    // niente contenuti misti, niente debug della WebView nelle build di rilascio
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    // Android 15+: l'app disegna sotto le barre di sistema; Capacitor aggiunge i margini
    adjustMarginsForEdgeToEdge: 'auto',
  },
  plugins: {
    // notifiche delle scadenze: icona bianca dell'app e colore terracotta
    LocalNotifications: { smallIcon: 'ic_stat_quadra', iconColor: '#C15F3C' },
  },
};

export default config;
