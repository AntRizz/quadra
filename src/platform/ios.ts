// iPhone e iPad: Quadra si usa come app dalla schermata Home (PWA di Safari), senza App Store.
// Qui le poche differenze rispetto all'app Android, così le schermate restano le stesse.
import { isNative } from './native';

/** iPhone, iPod o iPad (anche iPadOS, che si presenta come un Mac con lo schermo touch). */
export function isIOS(): boolean {
  if (typeof navigator === 'undefined' || isNative()) return false;
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
}

/** Versione principale di iOS (0 se non è iOS o non si riconosce). */
export function iosMajor(): number {
  if (!isIOS()) return 0;
  const m = /OS (\d+)_/.exec(navigator.userAgent) ?? /Version\/(\d+)/.exec(navigator.userAgent);
  return m ? Number(m[1]) : 0;
}

/** Comportamento come l'app Android (sblocco biometrico proposto e aperto da solo, file salvati con un pannello). */
export const appLike = (): boolean => isNative() || isIOS();

/** Aperta dall'icona sulla schermata Home (non da una scheda di Safari). */
export function isStandalone(): boolean {
  try {
    return (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    return false;
  }
}

/** Nome dello sblocco biometrico come lo conosce chi usa il telefono. */
export const bioName = (): string => (isIOS() ? 'Face ID' : 'impronta');
/** "con l'impronta" / "con Face ID" */
export const bioWith = (): string => (isIOS() ? 'con Face ID' : 'con l’impronta');
/** "l'impronta" / "Face ID" (soggetto o complemento) */
export const bioThe = (): string => (isIOS() ? 'Face ID' : 'l’impronta');

/** Nell'iPhone i file custom (.finbak, .quadragruppo, .p7m) restano grigi se il selettore filtra per estensione:
 *  lì si lascia scegliere qualsiasi file e il contenuto lo controlla l'app, come già fa. */
export const pickerAccept = (accept: string): string | undefined => (isIOS() ? undefined : accept);

/** Altezza della tastiera di iOS sopra la pagina (in px), come variabile CSS --kb, per i pannelli dal basso. */
export function watchKeyboard(): void {
  if (!isIOS()) return;
  const root = document.documentElement;
  root.classList.add('ios');
  if (isStandalone()) root.classList.add('ios-app');
  const vv = window.visualViewport;
  if (!vv) return;
  const update = () => {
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    root.style.setProperty('--kb', `${kb > 80 ? kb : 0}px`);
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  update();
}

export interface ReadyFile {
  bytes: Uint8Array | string;
  name: string;
  mime: string;
}

/** iPhone: il file è pronto; il pannello "Salva in File" lo mostra (ui/IosShell.tsx). */
export function offerFile(f: ReadyFile): void {
  window.dispatchEvent(new CustomEvent<ReadyFile>('quadra-file', { detail: f }));
}
