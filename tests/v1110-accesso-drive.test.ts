// 1.11.0: nome utente + password, Google Drive (spazio nascosto dell'app), notifiche.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeUser, passwordProblem, suggestPassword, userFromName } from '../src/crypto/password';
import { findByUser, profileUser, uniqueUser, type Profile } from '../src/storage/profiles';
import { DAILY_KEEP, planDriveSave, restoreChoices, type DriveFile } from '../src/domain/driveFiles';

vi.mock('../src/platform/account', () => {
  class NeedsGoogleConsentError extends Error {}
  return {
    NeedsGoogleConsentError,
    googleToken: vi.fn(async () => 'tok'),
    forgetGoogleToken: vi.fn(async () => undefined),
    googleSignOut: vi.fn(async () => undefined),
  };
});

import { DRIVE_DELAY_MS, DriveSync } from '../src/ui/driveSync';
import * as account from '../src/platform/account';

describe('password del profilo', () => {
  it('rifiuta password deboli, accetta quelle suggerite', () => {
    expect(passwordProblem('1234567')).toMatch(/8/);
    expect(passwordProblem('12345678')).toMatch(/numeri/);
    expect(passwordProblem('aaaabbbb')).toMatch(/ripetuti/);
    expect(passwordProblem(' conspazio')).toMatch(/spazi/);
    expect(passwordProblem('cavallo-blu-7')).toBeNull();
    for (let i = 0; i < 50; i++) {
      const p = suggestPassword();
      expect(p).toMatch(/^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/);
      expect(p).not.toMatch(/[01lIO]/);
      expect(passwordProblem(p)).toBeNull();
    }
    expect(new Set(Array.from({ length: 30 }, suggestPassword)).size).toBe(30);
  });

  it('nome utente dal nome, unico sul telefono, si ritrova senza badare alle maiuscole', () => {
    expect(userFromName('Anna Rossi')).toBe('anna.rossi');
    expect(userFromName('Niccolò D’Amato')).toBe('niccolo.d.amato');
    expect(userFromName('  ')).toBe('quadra');
    const list: Profile[] = [
      { id: 'main', name: 'Il mio profilo', color: '#000' }, // profilo di prima della 1.11, senza nome utente
      { id: 'p2', name: 'Anna', color: '#111', user: 'anna' },
    ];
    expect(profileUser(list[0])).toBe('il.mio.profilo');
    expect(findByUser(list, '  ANNA ')?.id).toBe('p2');
    expect(findByUser(list, 'il.mio.profilo')?.id).toBe('main');
    expect(findByUser(list, 'nessuno')).toBeUndefined();
    expect(uniqueUser(list, 'Anna')).toBe('anna2');
    expect(uniqueUser(list, 'anna', 'p2')).toBe('anna'); // il proprio nome utente non conta come doppione
    expect(normalizeUser(' Mario ')).toBe('mario');
  });
});

const f = (id: string, kind: string, extra: Record<string, string> = {}, modifiedTime = '2026-12-10T10:00:00Z'): DriveFile => ({
  id,
  name: id,
  modifiedTime,
  appProperties: { quadra: '1', qid: 'Q', kind, profile: 'Casa', ...extra },
});

describe('file su Google Drive', () => {
  it('prima volta: crea la copia corrente e quella di oggi', () => {
    expect(planDriveSave([], 'Q', '2026-12-13')).toEqual({ currentId: null, needDaily: true, deleteIds: [] });
  });

  it('sovrascrive la corrente, tiene 7 copie giornaliere, ignora gli altri archivi', () => {
    const days = Array.from({ length: 9 }, (_, i) => f(`d${i}`, 'daily', { day: `2026-12-0${i + 1}` }));
    const other = { ...f('x', 'current'), appProperties: { quadra: '1', qid: 'ALTRO', kind: 'current' } };
    const plan = planDriveSave([f('c', 'current'), other, ...days], 'Q', '2026-12-13');
    expect(plan.currentId).toBe('c');
    expect(plan.needDaily).toBe(true);
    // 9 vecchie + 1 di oggi = 10: se ne cancellano 3 (le più vecchie)
    expect(plan.deleteIds.sort()).toEqual(['d0', 'd1', 'd2']);
    expect(DAILY_KEEP).toBe(7);
  });

  it('copia di oggi già fatta: niente seconda; doppioni della corrente via', () => {
    const plan = planDriveSave([f('c1', 'current', {}, '2026-12-13T09:00:00Z'), f('c2', 'current', {}, '2026-12-13T10:00:00Z'), f('t', 'daily', { day: '2026-12-13' })], 'Q', '2026-12-13');
    expect(plan).toEqual({ currentId: 'c2', needDaily: false, deleteIds: ['c1'] });
  });

  it('al ripristino: prima gli ultimi salvataggi, poi le copie dei giorni', () => {
    const list = restoreChoices([f('d', 'daily', { day: '2026-12-12' }, '2026-12-12T08:00:00Z'), f('c', 'current', {}, '2026-12-13T08:00:00Z'), { id: 'z', name: 'estraneo' }]);
    expect(list.map((c) => c.id)).toEqual(['c', 'd']);
    expect(list[0]).toMatchObject({ profile: 'Casa', kind: 'current' });
  });
});

// archivio finto: quanto basta a DriveSync (meta, modifiche, backup cifrato)
function fakeSession() {
  const meta = new Map<string, string>([['profile', JSON.stringify({ name: 'Casa', color: '#000', user: 'casa' })]]);
  const listeners = new Set<() => void>();
  const s = {
    ephemeral: false,
    dirty: false,
    backups: 0,
    db: {
      getMeta: (k: string) => meta.get(k) ?? null,
      run: (sql: string, params: string[]) => {
        if (sql.startsWith('DELETE')) meta.delete(params[0]);
        else meta.set(params[0], params[1]);
      },
      onChange: (fn: () => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    change() {
      s.dirty = true;
      listeners.forEach((l) => l());
    },
    async backupBlob() {
      s.backups++;
      s.dirty = false;
      return new Uint8Array([70, 73, 78, 86, 49, s.backups]);
    },
    async flush() {},
    meta,
  };
  return s;
}

describe('salvataggio automatico su Drive', () => {
  const calls: { method: string; url: string }[] = [];
  let files: DriveFile[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    calls.length = 0;
    files = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ method, url });
      if (url.includes('userinfo')) return new Response(JSON.stringify({ email: 'prova@example.com' }));
      if (method === 'GET' && url.includes('/files?')) return new Response(JSON.stringify({ files }));
      if (method === 'POST' || method === 'PATCH') {
        const created = { id: `f${calls.length}`, name: 'x', modifiedTime: new Date().toISOString(), appProperties: {} as Record<string, string> };
        // le proprietà vere sono nel corpo multipart: per il test basta sapere che c'è un file corrente
        if (method === 'POST' && !files.some((x) => x.appProperties?.kind === 'current')) files.push({ ...created, appProperties: { quadra: '1', qid: 'any', kind: 'current' } });
        return new Response(JSON.stringify(created));
      }
      return new Response('{}');
    }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('accedi con Google: salva email e fa subito il primo backup (corrente + giorno)', async () => {
    const s = fakeSession();
    const d = new DriveSync(s as never);
    expect(d.status().state).toBe('off');
    expect(await d.link()).toBe('prova@example.com');
    expect(account.googleToken).toHaveBeenCalledWith(true, null);
    expect(s.meta.get('google_email')).toBe('prova@example.com');
    expect(s.meta.get('drive_qid')).toMatch(/^[0-9a-f]{18}$/);
    expect(calls.filter((c) => c.method === 'POST' && c.url.includes('/upload/'))).toHaveLength(2);
    expect(d.status()).toMatchObject({ state: 'ok', email: 'prova@example.com', auto: true });
    expect(s.meta.get('last_drive_at')).toBeTruthy();
  });

  it('non a ogni tocco: un solo caricamento 30 secondi dopo l’ultima modifica', async () => {
    const s = fakeSession();
    s.meta.set('google_email', 'prova@example.com');
    s.meta.set('drive_qid', 'Q');
    const d = new DriveSync(s as never);
    calls.length = 0;
    for (let i = 0; i < 5; i++) {
      s.change();
      await vi.advanceTimersByTimeAsync(5_000);
    }
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(DRIVE_DELAY_MS);
    expect(s.backups).toBe(1);
    expect(calls.filter((c) => c.url.includes('/upload/')).length).toBeGreaterThan(0);
    await d.close();
  });

  it('uscendo dall’app con modifiche in sospeso si carica subito; spento, niente', async () => {
    const s = fakeSession();
    s.meta.set('google_email', 'prova@example.com');
    const d = new DriveSync(s as never);
    s.change();
    d.flushSoon();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.backups).toBe(1);

    await d.setAuto(false);
    calls.length = 0;
    s.change();
    await vi.advanceTimersByTimeAsync(DRIVE_DELAY_MS * 2);
    expect(calls).toHaveLength(0);
  });

  it('senza consenso di Google (sessione scaduta sul sito): niente errori a raffica, stato «ricollega»', async () => {
    const s = fakeSession();
    s.meta.set('google_email', 'prova@example.com');
    const d = new DriveSync(s as never);
    vi.mocked(account.googleToken).mockRejectedValueOnce(new account.NeedsGoogleConsentError('scaduta'));
    await d.saveNow(false);
    expect(d.status().state).toBe('consent');
  });

  it('dati di esempio: mai su Drive', async () => {
    const s = fakeSession();
    s.ephemeral = true;
    await expect(new DriveSync(s as never).link()).rejects.toThrow(/esempio/);
  });
});
