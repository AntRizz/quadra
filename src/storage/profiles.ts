// Profili sullo stesso telefono: nome, nome utente e colore, niente email e niente server.
// Ogni profilo ha il suo archivio cifrato con il suo PIN (vedi idb.ts). L'elenco qui sotto contiene solo
// nome e colore, per mostrarli nella schermata di accesso; i dati restano nell'archivio cifrato.
import { getShared, putShared, setCurrentProfile, vaultExists } from './idb';
import { normalizeUser, userFromName } from '../crypto/password';

export interface Profile {
  id: string;
  name: string;
  color: string;
  /** nome utente per l'accesso (dalla 1.11); i profili più vecchi lo ricevono dal nome alla prima apertura */
  user?: string;
}

export const PROFILE_COLORS = ['#a9503a', '#296c97', '#2f9a9e', '#d29b41', '#924e87', '#8aa33a', '#782c39', '#5d5d6e'];

const LIST = 'profiles';
const ACTIVE = 'active_profile';
export const FIRST_PROFILE = 'main';

/** Profili del telefono. Il primo avvio dopo l'aggiornamento trasforma l'archivio esistente nel primo profilo. */
export async function listProfiles(): Promise<Profile[]> {
  const list = (await getShared<Profile[]>(LIST)) ?? [];
  if (!list.some((p) => p.id === FIRST_PROFILE) && (await vaultExists(FIRST_PROFILE))) {
    list.unshift({ id: FIRST_PROFILE, name: 'Il mio profilo', color: PROFILE_COLORS[0] });
    await putShared(LIST, list);
  }
  return list;
}

export async function saveProfile(p: Profile): Promise<Profile[]> {
  const list = await listProfiles();
  const i = list.findIndex((x) => x.id === p.id);
  if (i >= 0) list[i] = p;
  else list.push(p);
  await putShared(LIST, list);
  return list;
}

export async function removeProfile(id: string): Promise<Profile[]> {
  const list = (await listProfiles()).filter((p) => p.id !== id);
  await putShared(LIST, list);
  if ((await getShared<string>(ACTIVE)) === id) await putShared(ACTIVE, list[0]?.id ?? FIRST_PROFILE);
  return list;
}

/** Profilo aperto l'ultima volta (quello proposto all'avvio). */
export async function activeProfile(): Promise<string> {
  const list = await listProfiles();
  const a = await getShared<string>(ACTIVE);
  return a && list.some((p) => p.id === a) ? a : list[0]?.id ?? FIRST_PROFILE;
}

/** Sceglie il profilo su cui lavorare e lo ricorda per il prossimo avvio. */
export async function selectProfile(id: string): Promise<void> {
  setCurrentProfile(id);
  await putShared(ACTIVE, id);
}

/** Id per un profilo nuovo. Il primo profilo del telefono usa le chiavi di sempre. */
export async function newProfileId(): Promise<string> {
  const list = await listProfiles();
  if (!list.length && !(await vaultExists(FIRST_PROFILE))) return FIRST_PROFILE;
  let id = '';
  do id = `p${Math.random().toString(36).slice(2, 8)}`;
  while (list.some((p) => p.id === id));
  return id;
}

/** Nome utente con cui si entra nel profilo (quello salvato, oppure ricavato dal nome). */
export function profileUser(p: Pick<Profile, 'name' | 'user'>): string {
  return p.user || userFromName(p.name);
}

/** Profilo con questo nome utente (maiuscole e spazi ai lati non contano). */
export function findByUser(list: Profile[], user: string): Profile | undefined {
  const u = normalizeUser(user);
  return u ? list.find((p) => normalizeUser(profileUser(p)) === u) : undefined;
}

/** Nome utente libero su questo telefono: se è già preso da un altro profilo aggiunge un numero. */
export function uniqueUser(list: Profile[], wanted: string, selfId?: string): string {
  const base = normalizeUser(wanted) || 'quadra';
  let u = base;
  for (let n = 2; list.some((p) => p.id !== selfId && normalizeUser(profileUser(p)) === u); n++) u = `${base}${n}`;
  return u;
}

export function initials(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? '?') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}
