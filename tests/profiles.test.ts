import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { loadVault, saveVault, setCurrentProfile, getLocal, putLocal } from '../src/storage/idb';
import { activeProfile, listProfiles, newProfileId, removeProfile, saveProfile, selectProfile } from '../src/storage/profiles';

describe('profili sul telefono', () => {
  it("l'archivio di prima diventa il primo profilo e ogni profilo ha i suoi dati", async () => {
    setCurrentProfile('main');
    await saveVault(new Uint8Array([1, 2, 3])); // archivio creato prima dei profili
    const list = await listProfiles();
    expect(list.map((p) => p.id)).toEqual(['main']);
    expect(await activeProfile()).toBe('main');

    const id = await newProfileId();
    expect(id).not.toBe('main');
    await selectProfile(id);
    expect(await loadVault()).toBeNull(); // il profilo nuovo parte vuoto
    await saveVault(new Uint8Array([9]));
    await putLocal('recovery', 'r2');
    await saveProfile({ id, name: 'Anna', color: '#296c97' });
    expect(await activeProfile()).toBe(id);

    setCurrentProfile('main');
    expect(Array.from((await loadVault())!)).toEqual([1, 2, 3]);
    expect(await getLocal('recovery')).toBeNull();

    await removeProfile(id);
    expect((await listProfiles()).map((p) => p.id)).toEqual(['main']);
    expect(await activeProfile()).toBe('main');
  });
});
