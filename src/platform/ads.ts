// Pubblicità discreta: un solo banner in fondo ad alcune schermate, solo nell'app Android gratuita.
// Mai su PIN, configurazione, importazione, inserimento e backup; mai a schermo intero. Niente pubblicità sul sito.
// Chi ha l'abbonamento non la vede. Prima del primo annuncio Google chiede il consenso (UMP) dove la legge lo richiede.
//
// SPENTA finché non c'è l'account AdMob: ADS.enabled = false. Per accenderla servono l'ID app (AndroidManifest.xml,
// com.google.android.gms.ads.APPLICATION_ID, oggi quello di prova di Google) e l'ID del banner qui sotto,
// poi privacy policy e scheda "Sicurezza dei dati" aggiornate (l'SDK di Google raccoglie l'ID pubblicitario).
// ATTENZIONE AD_ID: oggi il manifest TOGLIE il permesso com.google.android.gms.permission.AD_ID (tools:node="remove").
// Quando si accende la pubblicità: o si rimette il permesso (togliendo quella riga) e nel Play Console si dichiara
// "usa l'ID pubblicità" + "ID dispositivo" in Sicurezza dei dati; oppure lo si lascia tolto, si dichiara che l'app
// NON usa l'ID pubblicità e si toglie "ID dispositivo" dalla scheda. Le due cose devono combaciare, o Play rifiuta l'aggiornamento.
import { isNative } from './native';

export const ADS = {
  enabled: false,
  /** banner adattivo di prova di Google: va sostituito con quello dell'account AdMob */
  bannerId: 'ca-app-pub-3940256099942544/9214589741',
  testing: true,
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

function watchOverlays() {
  if (observer || typeof MutationObserver === 'undefined') return;
  observer = new MutationObserver(() => {
    const b = !!document.querySelector('.sheet-backdrop, .modal-backdrop, .lock');
    if (b === blocked) return;
    blocked = b;
    void apply();
  });
  observer.observe(document.body, { childList: true, subtree: true });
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
  await AdMob.showPrivacyOptionsForm();
}
