// 1.6.0: password dei backup, più forte del PIN di 6 cifre. I backup col PIN restano apribili.
import { describe, expect, it } from 'vitest';
import { backupPasswordProblem, decryptWithPin, deriveKey, encrypt, isPasswordBackup, readHeader, WrongPinError } from '../src/crypto/vault';

const data = new TextEncoder().encode('archivio di prova');

describe('password dei backup', () => {
  it('backup col PIN: come prima, non segnato come password', async () => {
    const blob = await encrypt(await deriveKey('123456', undefined, 1000), data);
    expect(isPasswordBackup(blob)).toBe(false);
    expect(new TextDecoder().decode((await decryptWithPin('123456', blob)).plain)).toBe('archivio di prova');
  });

  it('backup con password: si riconosce dall’intestazione e si apre solo con la password', async () => {
    const blob = await encrypt(await deriveKey('cavallo batteria graffetta', undefined, 1000), data, true);
    expect(isPasswordBackup(blob)).toBe(true);
    expect(readHeader(blob).iterations).toBe(1000);
    expect(new TextDecoder().decode((await decryptWithPin('cavallo batteria graffetta', blob)).plain)).toBe('archivio di prova');
    await expect(decryptWithPin('123456', blob)).rejects.toBeInstanceOf(WrongPinError);
    // basta l'inizio del file per saperlo (la schermata di ripristino legge solo quello)
    expect(isPasswordBackup(blob.slice(0, 64))).toBe(true);
  });

  it('password deboli rifiutate', () => {
    expect(backupPasswordProblem('123456789012')).toMatch(/numeri/);
    expect(backupPasswordProblem('corta')).toMatch(/10/);
    expect(backupPasswordProblem('aaaaaaaaaaaa')).toMatch(/ripetuti/);
    expect(backupPasswordProblem(' spazio iniziale')).toMatch(/spazi/);
    expect(backupPasswordProblem('cavallo batteria graffetta')).toBeNull();
  });
});
