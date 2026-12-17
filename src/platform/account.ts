// Gestore password del telefono e autorizzazione di Google (plugin AccountPlugin.java nell'app Android;
// sul sito e su iPhone: gestore password del browser e Google Identity Services).
import { registerPlugin } from '@capacitor/core';
import { isNative } from './native';
import { GOOGLE_WEB_CLIENT_ID } from './googleConfig';

interface AccountPluginApi {
  savePassword(o: { username: string; password: string }): Promise<void>;
  getPassword(): Promise<{ username: string; password: string }>;
  googleAuthorize(o: { interactive: boolean; email?: string }): Promise<{ accessToken: string }>;
  googleClearToken(o: { token: string }): Promise<void>;
  googleRevoke(o: { email: string }): Promise<void>;
  openNotificationSettings(): Promise<void>;
}
// Attenzione: il proxy del plugin non va mai restituito da una Promise o da una funzione async
// (JavaScript chiamerebbe then() sul telefono). Si usano solo i suoi metodi.
const Account = registerPlugin<AccountPluginApi>('QuadraAccount');

const code = (e: unknown): string => String((e as { code?: unknown })?.code ?? '');

export class AccountCancelledError extends Error {}
export class NoSavedPasswordError extends Error {}
/** Google vuole il consenso: si chiede solo dopo un tocco. */
export class NeedsGoogleConsentError extends Error {}

// ---------- password ----------

/** Il telefono (o il browser) può salvare e riproporre le password di Quadra? */
export function passwordManagerAvailable(): boolean {
  if (isNative()) return true;
  return typeof window !== 'undefined' && 'PasswordCredential' in window && !!navigator.credentials;
}

/**
 * Propone di salvare nome utente e password nel gestore password (Google, Samsung, Chrome…).
 * Non blocca mai l'accesso: se non si salva, si entra lo stesso.
 */
export async function savePassword(username: string, password: string): Promise<boolean> {
  try {
    if (isNative()) {
      await Account.savePassword({ username, password });
      return true;
    }
    const W = window as unknown as { PasswordCredential?: new (d: { id: string; password: string; name?: string }) => Credential };
    if (W.PasswordCredential && navigator.credentials) {
      await navigator.credentials.store(new W.PasswordCredential({ id: username, password, name: `Quadra (${username})` }));
      return true;
    }
  } catch {
    /* annullato o non disponibile */
  }
  return false;
}

/** Chiede al gestore password una password salvata per Quadra. */
export async function savedPassword(): Promise<{ username: string; password: string }> {
  if (isNative()) {
    try {
      return await Account.getPassword();
    } catch (e) {
      if (code(e) === 'CANCELLED') throw new AccountCancelledError('Annullato');
      if (code(e) === 'NONE') throw new NoSavedPasswordError('Nel gestore password non c’è ancora una password di Quadra.');
      throw e;
    }
  }
  const c = (await navigator.credentials?.get({ password: true, mediation: 'optional' } as CredentialRequestOptions)) as (Credential & { password?: string }) | null;
  if (!c?.password) throw new NoSavedPasswordError('Nessuna password salvata nel browser per Quadra.');
  return { username: c.id, password: c.password };
}

export async function openNotificationSettings(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    await Account.openNotificationSettings();
    return true;
  } catch {
    return false;
  }
}

// ---------- Google ----------

/** Google è utilizzabile qui? Nell'app sempre (client Android); sul sito solo con l'ID client web configurato. */
export function googleAvailable(): boolean {
  return isNative() || !!GOOGLE_WEB_CLIENT_ID;
}

let webToken: { token: string; expires: number } | null = null;
let gisLoading: Promise<void> | null = null;

interface GisTokenResponse { access_token?: string; expires_in?: number | string; error?: string }
interface GisApi {
  accounts: {
    oauth2: {
      initTokenClient(c: { client_id: string; scope: string; login_hint?: string; callback: (r: GisTokenResponse) => void; error_callback?: (e: { type?: string }) => void }): { requestAccessToken(o?: { prompt?: string }): void };
      revoke(token: string, done: () => void): void;
    };
  };
}
const gis = () => (window as unknown as { google?: GisApi }).google;

function loadGis(): Promise<void> {
  if (gis()?.accounts?.oauth2) return Promise.resolve();
  gisLoading ??= new Promise<void>((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => res();
    s.onerror = () => {
      gisLoading = null;
      rej(new Error('Google non raggiungibile: controlla la connessione.'));
    };
    document.head.appendChild(s);
  });
  return gisLoading;
}

/**
 * Sul sito la finestra di Google si apre solo subito dopo un tocco: lo script di Google va caricato prima
 * (all'apertura della schermata), altrimenti il browser blocca il popup. Nell'app Android non serve.
 */
export function preloadGoogle(): void {
  if (!isNative() && GOOGLE_WEB_CLIENT_ID) void loadGis().catch(() => undefined);
}

/** Collegare Google subito alla creazione del profilo: solo nell'app (sul sito il popup verrebbe bloccato). */
export const googleAtCreate = (): boolean => isNative();

export const DRIVE_SCOPES = 'https://www.googleapis.com/auth/drive.appdata email';

/**
 * Token per Drive. interactive=false: solo se Google lo concede senza chiedere nulla (accesso già dato),
 * altrimenti NeedsGoogleConsentError. interactive=true: mostra la scelta dell'account e il consenso.
 */
export async function googleToken(interactive: boolean, email?: string | null): Promise<string> {
  if (isNative()) {
    try {
      return (await Account.googleAuthorize({ interactive, email: email ?? undefined })).accessToken;
    } catch (e) {
      if (code(e) === 'NEEDS_CONSENT') throw new NeedsGoogleConsentError('Serve di nuovo il consenso di Google.');
      if (code(e) === 'CANCELLED') throw new AccountCancelledError('Accesso a Google annullato');
      throw e;
    }
  }
  if (webToken && webToken.expires > Date.now() + 60_000) return webToken.token;
  if (!interactive) throw new NeedsGoogleConsentError('Sessione Google scaduta: tocca per ricollegare.');
  if (!GOOGLE_WEB_CLIENT_ID) throw new Error('Accesso con Google non ancora configurato sul sito.');
  await loadGis();
  return new Promise<string>((resolve, reject) => {
    const client = gis()!.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_WEB_CLIENT_ID,
      scope: DRIVE_SCOPES,
      login_hint: email ?? undefined,
      callback: (r) => {
        if (!r.access_token) return reject(new Error(r.error ? `Google: ${r.error}` : 'Google non ha concesso l’accesso.'));
        webToken = { token: r.access_token, expires: Date.now() + Number(r.expires_in ?? 3600) * 1000 };
        resolve(r.access_token);
      },
      error_callback: (e) => reject(e?.type === 'popup_closed' ? new AccountCancelledError('Accesso a Google annullato') : new Error('Finestra di Google non aperta: consenti i popup per questo sito.')),
    });
    client.requestAccessToken();
  });
}

/** Drive ha rifiutato il token (scaduto o revocato): lo si dimentica, la prossima richiesta ne prende uno nuovo. */
export async function forgetGoogleToken(token: string): Promise<void> {
  if (webToken?.token === token) webToken = null;
  if (isNative()) await Account.googleClearToken({ token }).catch(() => undefined);
}

/** Scollega Google da Quadra (i backup su Drive restano finché non si cancellano). */
export async function googleSignOut(email: string | null, token?: string): Promise<void> {
  if (isNative()) {
    if (email) await Account.googleRevoke({ email }).catch(() => undefined);
    return;
  }
  const t = token ?? webToken?.token;
  webToken = null;
  if (t && gis()?.accounts?.oauth2) await new Promise<void>((r) => gis()!.accounts.oauth2.revoke(t, () => r()));
}
