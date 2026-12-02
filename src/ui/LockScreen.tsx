import { useEffect, useState } from 'react';
import { BiometricCancelledError, BiometricUnsupportedError, biometricAvailable, biometricEnabled, enableBiometric, pinFromBiometric } from '../crypto/biometric';
import { isNative } from '../platform/native';
import { ThemeButton } from './theme';
import { createVault, openDemo, restoreBackup, unlockVault, wipeDevice, type SaveCb, type Session } from './session';
import { NotAVaultError, WrongPinError } from '../crypto/vault';
import { readDeviceBackup } from '../platform/deviceBackup';

type Mode = 'unlock' | 'create' | 'restore' | 'device';

export function LockScreen({ hasData, onOpen, onSave }: { hasData: boolean; onOpen: (s: Session) => void; onSave: SaveCb }) {
  const [mode, setMode] = useState<Mode>(hasData ? 'unlock' : 'create');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bio, setBio] = useState(false);
  // impronta non ancora attiva ma possibile: si propone di attivarla insieme al PIN
  const [bioAvail, setBioAvail] = useState(false);
  const [useBio, setUseBio] = useState(true);
  // app reinstallata o telefono nuovo: Android ha rimesso la copia automatica dell'archivio
  const [found, setFound] = useState<{ bytes: Uint8Array; savedAt: string | null } | null>(null);

  useEffect(() => {
    if (hasData) return;
    void readDeviceBackup().then((b) => {
      if (!b) return;
      setFound(b);
      setMode('device');
    });
  }, [hasData]);

  useEffect(() => {
    void biometricAvailable().then(setBioAvail).catch(() => setBioAvail(false));
  }, []);

  useEffect(() => {
    if (!hasData) return;
    void biometricEnabled().then((on) => {
      setBio(on);
      if (!on) return;
      (document.activeElement as HTMLElement | null)?.blur();
      // nell'app Android il sensore si apre da solo, come nelle app delle banche
      if (isNative()) void unlockWithBio();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasData]);

  async function unlockWithBio() {
    setError(null);
    setBusy(true);
    try {
      const p = await pinFromBiometric();
      onOpen(await unlockVault(p, onSave));
    } catch (err) {
      if (err instanceof BiometricCancelledError) setError('Impronta non letta o annullata: riprova o usa il PIN.');
      else if (err instanceof BiometricUnsupportedError) { setBio(false); setError(err.message); }
      else if (err instanceof WrongPinError) setError('L’impronta non è più valida (PIN cambiato): usa il PIN.');
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === 'create') {
      if (pin.length < 6) return setError('Usa almeno 6 caratteri.');
      if (pin !== pin2) return setError('I due PIN non coincidono.');
    }
    if (mode === 'restore' && !file) return setError('Scegli il file di backup.');
    if (mode === 'create' && found && !window.confirm('Iniziando da zero, la copia trovata sul telefono verrà sostituita dal nuovo archivio. Continuare?')) return;
    setBusy(true);
    const p = pin;
    try {
      let s: Session;
      if (mode === 'unlock') s = await unlockVault(p, onSave);
      else if (mode === 'create') s = await createVault(p, onSave);
      else if (mode === 'device') s = await restoreBackup(found!.bytes, p, onSave);
      else s = await restoreBackup(new Uint8Array(await file!.arrayBuffer()), p, onSave);
      if (offerBio && useBio) {
        // se l'impronta non va o viene annullata si entra lo stesso: si può riattivare da Altro › Backup e sicurezza
        await enableBiometric(p).catch(() => undefined);
      }
      onOpen(s);
    } catch (err) {
      if (err instanceof WrongPinError) setError('PIN errato.');
      else if (err instanceof NotAVaultError) setError('Questo file non è un backup dell’app.');
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setPin('');
      setPin2('');
    }
  }

  const offerBio = isNative() && bioAvail && !(bio && mode === 'unlock');

  async function wipe() {
    const ok = window.prompt('Tutti i dati su questo telefono verranno cancellati per sempre. Scrivi CANCELLA per confermare.');
    if (ok !== 'CANCELLA') return;
    await wipeDevice();
    setMode('create');
  }

  return (
    <main className="lock">
      <ThemeButton className="lock-theme" />
      <div className="lock-card">
        <div className="lock-logo" aria-hidden="true" />
        <h1>Quadra</h1>
        <p className="muted">I tuoi dati restano su questo telefono, cifrati.</p>
        {mode === 'device' && found && (
          <p className="ok-note">
            Ho trovato una copia dei tuoi dati{found.savedAt ? ` del ${new Date(found.savedAt).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}` : ''}, rimessa dal backup del telefono. Inserisci il PIN per riaprirla.
          </p>
        )}
        {bio && mode === 'unlock' && (
          <>
            <button type="button" className="btn primary wide bio-btn" disabled={busy} onClick={() => void unlockWithBio()}>
              <span aria-hidden="true">☝</span> Sblocca con l&rsquo;impronta
            </button>
            <p className="muted small or">oppure con il PIN</p>
          </>
        )}
        <form onSubmit={submit}>
          {mode === 'restore' && (
            <label className="field">
              <span className="field-label">File di backup (.finbak)</span>
              <input type="file" accept=".finbak,application/octet-stream" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          )}
          <label className="field">
            <span className="field-label">{mode === 'create' ? 'Scegli un PIN' : mode === 'restore' || mode === 'device' ? 'PIN del backup' : 'PIN'}</span>
            <input type="password" inputMode="numeric" autoComplete={mode === 'create' ? 'new-password' : 'current-password'} value={pin} onChange={(e) => setPin(e.target.value)} autoFocus={!bio} />
          </label>
          {mode === 'create' && (
            <>
              <label className="field">
                <span className="field-label">Ripeti il PIN</span>
                <input type="password" inputMode="numeric" autoComplete="new-password" value={pin2} onChange={(e) => setPin2(e.target.value)} />
              </label>
              <p className="warn">Se dimentichi il PIN i dati non si possono recuperare: nessuno, nemmeno chi ha creato l&rsquo;app, ha una copia.</p>
            </>
          )}
          {offerBio && (
            <label className="check">
              <input type="checkbox" checked={useBio} onChange={(e) => setUseBio(e.target.checked)} /> Le prossime volte apri con l&rsquo;impronta
            </label>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <button className={bio && mode === 'unlock' ? 'btn wide' : 'btn primary wide'} disabled={busy}>
            {busy ? 'Attendi…' : mode === 'create' ? 'Crea il mio archivio' : mode === 'restore' ? 'Ripristina' : mode === 'device' ? 'Riapri i miei dati' : 'Sblocca'}
          </button>
        </form>
        <div className="lock-links">
          {mode !== 'restore' && <button className="link" onClick={() => setMode('restore')}>Ripristina da un file di backup</button>}
          {mode === 'restore' && <button className="link" onClick={() => setMode(hasData ? 'unlock' : found ? 'device' : 'create')}>Indietro</button>}
          {mode === 'device' && <button className="link" onClick={() => setMode('create')}>Inizia da zero</button>}
          {mode === 'create' && <button className="link" disabled={busy} onClick={() => void openDemo(onSave).then(onOpen)}>Prima dai un&rsquo;occhiata con dati di esempio</button>}
          {mode === 'create' && found && <button className="link" onClick={() => setMode('device')}>Riapri la copia trovata</button>}
          {hasData && mode === 'unlock' && <button className="link danger" onClick={wipe}>Ho dimenticato il PIN: cancella tutto</button>}
        </div>
        {hasData && mode === 'restore' && <p className="warn">Il ripristino sostituisce i dati attuali di questo telefono.</p>}
      </div>
    </main>
  );
}
