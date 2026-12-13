import { beforeEach, describe, expect, it, vi } from 'vitest';

// app Android simulata: plugin nativo finto e archivio locale in memoria
const native = vi.hoisted(() => ({ decrypt: vi.fn(), encrypt: vi.fn(), isAvailable: vi.fn(), remove: vi.fn(), cancel: vi.fn() }));
const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => native,
}));
vi.mock('../src/storage/idb', () => ({
  getLocal: async (k: string) => store.get(k) ?? null,
  putLocal: async (k: string, v: unknown) => void store.set(k, v),
  deleteLocal: async (k: string) => void store.delete(k),
}));

const bio = await import('../src/crypto/biometric');
const { bioErrorMessage } = await import('../src/ui/bioMessages');
const { WrongPinError } = await import('../src/crypto/vault');

const fail = (code: string, message = 'x') => Object.assign(new Error(message), { code });

describe('sblocco con impronta (Android)', () => {
  beforeEach(() => {
    store.clear();
    store.set('biometric-android', { data: 'AAA', iv: 'BBB' });
    for (const f of Object.values(native)) f.mockReset();
    native.cancel.mockResolvedValue(undefined);
    native.remove.mockResolvedValue(undefined);
  });

  it('due richieste ravvicinate aprono UNA sola finestra e ricevono lo stesso PIN', async () => {
    let resolve!: (v: { secret: string }) => void;
    native.decrypt.mockReturnValue(new Promise((r) => (resolve = r)));
    const a = bio.pinFromBiometric();
    const b = bio.pinFromBiometric();
    await new Promise((r) => setTimeout(r, 0));
    resolve({ secret: '123456' });
    expect(await a).toBe('123456');
    expect(await b).toBe('123456');
    expect(native.decrypt).toHaveBeenCalledTimes(1);
    // finita la prima, una nuova richiesta riapre il sensore
    native.decrypt.mockResolvedValue({ secret: '123456' });
    await bio.pinFromBiometric();
    expect(native.decrypt).toHaveBeenCalledTimes(2);
  });

  it('distingue annullata da chi usa l’app, troppi tentativi ed errore del sensore', async () => {
    native.decrypt.mockRejectedValueOnce(fail('CANCELLED'));
    const user = await bio.pinFromBiometric().catch((e) => e);
    expect(user).toBeInstanceOf(bio.BiometricCancelledError);
    expect(user.byUser).toBe(true);
    expect(bioErrorMessage(user, true)).toBeNull(); // «Usa il PIN»: nessun messaggio rosso

    native.decrypt.mockRejectedValueOnce(fail('LOCKOUT'));
    const lock = await bio.pinFromBiometric().catch((e) => e);
    expect(lock).toBeInstanceOf(bio.BiometricLockoutError);
    expect(bioErrorMessage(lock, true)).toMatch(/Troppi tentativi/);

    native.decrypt.mockRejectedValueOnce(fail('FAILED'));
    const sys = await bio.pinFromBiometric().catch((e) => e);
    expect(sys).toBeInstanceOf(bio.BiometricCancelledError);
    expect(sys.byUser).toBe(false);
    expect(bioErrorMessage(sys, true)).toMatch(/riprovare o usa la password/);

    expect(bioErrorMessage(new WrongPinError(), true)).toMatch(/password cambiata/);
    expect(store.has('biometric-android')).toBe(true); // nessuno di questi spegne l'impronta
  });

  it('impronte cambiate nel telefono: si spegne l’impronta e si chiede il PIN', async () => {
    native.decrypt.mockRejectedValueOnce(fail('INVALID'));
    const e = await bio.pinFromBiometric().catch((x) => x);
    expect(e).toBeInstanceOf(bio.BiometricUnsupportedError);
    expect(store.has('biometric-android')).toBe(false);
    expect(native.remove).toHaveBeenCalled();
  });

  it('entrando con il PIN chiude la finestra dell’impronta solo se è aperta', async () => {
    bio.cancelBiometric();
    expect(native.cancel).not.toHaveBeenCalled();
    native.decrypt.mockReturnValue(new Promise(() => undefined));
    void bio.pinFromBiometric();
    bio.cancelBiometric();
    expect(native.cancel).toHaveBeenCalledTimes(1);
  });
});

describe('attesa dell’app in primo piano', () => {
  function fakeDoc(state: 'visible' | 'hidden') {
    const t = new EventTarget() as EventTarget & { visibilityState: string };
    t.visibilityState = state;
    return t;
  }

  it('con l’app visibile parte subito', async () => {
    await expect(bio.whenVisible(fakeDoc('visible') as unknown as Document)).resolves.toBeUndefined();
  });

  it('con l’app in sottofondo aspetta che torni visibile', async () => {
    const d = fakeDoc('hidden');
    let done = false;
    const p = bio.whenVisible(d as unknown as Document).then(() => (done = true));
    d.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 0));
    expect(done).toBe(false);
    d.visibilityState = 'visible';
    d.dispatchEvent(new Event('visibilitychange'));
    await p;
    expect(done).toBe(true);
  });
});
