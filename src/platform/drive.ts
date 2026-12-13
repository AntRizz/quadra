// Google Drive, spazio nascosto dell'app (appDataFolder): l'utente non vede i file nel suo Drive, li vede solo
// Quadra con il suo account. Ci vanno SOLO file di backup già cifrati sul telefono (come i .finbak scaricati).
import type { DriveFile } from '../domain/driveFiles';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

export class DriveAuthError extends Error {}

async function call(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
  } catch {
    throw new Error('Drive non raggiungibile: controlla la connessione.');
  }
  if (res.status === 401) throw new DriveAuthError('Accesso a Google scaduto');
  if (!res.ok) {
    let msg = `Drive ha risposto ${res.status}`;
    try {
      const j = (await res.json()) as { error?: { message?: string } };
      if (j.error?.message) msg += `: ${j.error.message}`;
    } catch { /* risposta non JSON */ }
    if (res.status === 403 && /storage|quota/i.test(msg)) msg = 'Spazio su Google Drive esaurito.';
    throw new Error(msg);
  }
  return res;
}

export async function listFiles(token: string): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let page = '';
  do {
    const q = new URLSearchParams({ spaces: 'appDataFolder', pageSize: '200', fields: 'nextPageToken,files(id,name,modifiedTime,size,appProperties)' });
    if (page) q.set('pageToken', page);
    const j = (await (await call(token, `${API}/files?${q}`)).json()) as { files?: DriveFile[]; nextPageToken?: string };
    out.push(...(j.files ?? []));
    page = j.nextPageToken ?? '';
  } while (page);
  return out;
}

function multipart(meta: object, bytes: Uint8Array): { body: Blob; type: string } {
  const boundary = `quadra${Math.random().toString(36).slice(2)}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
    bytes as BlobPart,
    `\r\n--${boundary}--`,
  ]);
  return { body, type: `multipart/related; boundary=${boundary}` };
}

/** Carica un file nuovo (id null) o sovrascrive quello esistente. */
export async function uploadFile(token: string, id: string | null, name: string, bytes: Uint8Array, appProperties: Record<string, string>): Promise<DriveFile> {
  const meta = id ? { name, appProperties } : { name, appProperties, parents: ['appDataFolder'] };
  const { body, type } = multipart(meta, bytes);
  const url = id ? `${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=multipart&fields=id,name,modifiedTime` : `${UPLOAD}/files?uploadType=multipart&fields=id,name,modifiedTime`;
  return (await (await call(token, url, { method: id ? 'PATCH' : 'POST', body, headers: { 'Content-Type': type } })).json()) as DriveFile;
}

export async function downloadFile(token: string, id: string): Promise<Uint8Array> {
  const res = await call(token, `${API}/files/${encodeURIComponent(id)}?alt=media`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function deleteFile(token: string, id: string): Promise<void> {
  try {
    await call(token, `${API}/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (e) {
    if (e instanceof DriveAuthError) throw e; // altri errori (file già cancellato): si ignora
  }
}

/** Email dell'account Google, da mostrare in Quadra (resta sul telefono). */
export async function accountEmail(token: string): Promise<string | null> {
  try {
    const j = (await (await call(token, 'https://www.googleapis.com/oauth2/v3/userinfo')).json()) as { email?: string };
    return j.email ?? null;
  } catch (e) {
    if (e instanceof DriveAuthError) throw e;
    return null;
  }
}
