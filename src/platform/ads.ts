// Pubblicità discreta: un solo banner in fondo ad alcune schermate, solo nell'app Android, solo a chi non è abbonato.
// Mai su PIN, configurazione, importazione, inserimento e backup; mai a schermo intero. Niente pubblicità sul sito.
// Prima del primo annuncio Google chiede il consenso (UMP, messaggio GDPR creato nell'account AdMob) dove la legge lo richiede.
//
// ID: arrivano dalla build (variabili del repository ADMOB_APP_ID e ADMOB_BANNER_ID, vedi docs/pubblicita-admob.md).
// Senza, l'app usa gli ID DI PROVA ufficiali di Google: il banner si vede con la scritta "Test Ad" e non rende nulla.
// L'ID app va nel manifest (android/app/build.gradle, manifestPlaceholders); l'ID del banner arriva qui da Vite.
// AD_ID: il permesso com.google.android.gms.permission.AD_ID resta (lo aggiunge l'SDK). Nel Play Console va dichiarato
// "l'app usa l'ID pubblicità" (scopo: pubblicità) e "ID dispositivo o altri ID" in Sicurezza dei dati.
import { isNative } from './native';

/** ID di prova ufficiali di Google (https://developers.google.com/admob/android/test-ads). */
export const TEST_BANNER_ID = 'ca-app-pub-3940256099942544/9214589741';
const fromBuild = (import.meta.env.VITE_ADMOB_BANNER_ID ?? '').trim();

/** Vero se l'ID ha la forma di un'unità pubblicitaria AdMob (ca-app-pub-<16 cifre>/<10 cifre>). */
export const isAdUnitId = (id: string) => /^ca-app-pub-\d{16}\/\d{10}$/.test(id);

export const ADS = {
  enabled: true,
  bannerId: isAdUnitId(fromBuild) ? fromBuild : TEST_BANNER_ID,
  /** annunci di prova finché non ci sono gli ID veri */
  testing: !isAdUnitId(fromBuild) || fromBuild === TEST_BANNER_ID,
};

/** Schermate dove il banner può comparire. */
export const AD_TABS = new Set(['cruscotto', 'conti']);

type AdMobModule = typeof import('@capacitor-community/admob');
let mod: Promise<AdMobModule> | null = null;
const admob = () => (mod ??= import('@capacitor-community/admob'));

let ready: Promise<boolean> | null = null;
let shown = false;
let wanted = false;
let blocked = false; // un foglio o una finestra aperta: niente banner sopra i pulsanti
let observer: MutationObserver | null = null;

export const adsActive = () => ADS.enabled && isNative();

/** Avvio e consenso. Restituisce false se gli annunci non si possono mostrare. */
function init(): Promise<boolean> {
  ready ??= (async () => {
    if (!adsActive()) return false;
    try {
      const { AdMob, AdmobConsentStatus } = await admob();
      await AdMob.initialize({ initializeForTesting: ADS.testing });
      let info = await AdMob.requestConsentInfo();
      if (info.status === AdmobConsentStatus.REQUIRED && info.isConsentFormAvailable) info = await AdMob.showConsentForm();
      watchOverlays();
      return info.canRequestAds;
    } catch {
      return false;
    }
  })();
  return ready;
}

/** Finestre che il banner (disegnato sopra la pagina) coprirebbe: guida compresa. */
const OVERLAYS = '.sheet-backdrop, .modal-backdrop, .lock, .tour';

function watchOverlays() {
  if (observer || typeof MutationObserver === 'undefined') return;
  observer = new MutationObserver(() => {
    const b = !!document.querySelector(OVERLAYS);
    if (b === blocked) return;
    blocked = b;
    void apply();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  blocked = !!document.querySelector(OVERLAYS); // una finestra già aperta quando parte il controllo
}

async function apply() {
  if (!(await init())) return;
  const { AdMob, BannerAdPosition, BannerAdSize } = await admob();
  const show = wanted && !blocked;
  try {
    if (show && !shown) {
      const tab = getComputedStyle(document.documentElement).getPropertyValue('--tabbar-h');
      await AdMob.showBanner({ adId: ADS.bannerId, adSize: BannerAdSize.ADAPTIVE_BANNER, position: BannerAdPosition.BOTTOM_CENTER, margin: parseInt(tab, 10) || 64, isTesting: ADS.testing });
      shown = true;
      document.documentElement.classList.add('with-ad');
    } else if (!show && shown) {
      await AdMob.removeBanner();
      shown = false;
      document.documentElement.classList.remove('with-ad');
    }
  } catch {
    /* nessun annuncio disponibile: la schermata resta com'è */
  }
}

/** Mostra o toglie il banner: lo chiama l'app quando cambia schermata o abbonamento. */
export function setBanner(on: boolean) {
  if (!adsActive()) return;
  wanted = on;
  void apply();
}

/** Riapre le scelte sul consenso (Altro › Privacy), dove la legge lo prevede. */
export async function privacyOptions(): Promise<void> {
  if (!(await init())) return;
  const { AdMob } = await admob();
  try {
    await AdMob.showPrivacyOptionsForm();
  } catch {
    window.dispatchEvent(new CustomEvent('quadra-note', { detail: 'Scelte sulla pubblicità non disponibili ora: riprova più tardi.' }));
  }
}
