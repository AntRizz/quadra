import { Ic } from './icons';
import { Fingerprint, ScanFace } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Cloud, Eye, EyeOff, KeyRound } from 'lucide-react';
import { BiometricCancelledError, BiometricUnsupportedError, biometricAvailable, biometricEnabled, cancelBiometric, enableBiometric, pinFromBiometric } from '../crypto/biometric';
import { appLike, bioWith, isIOS, isStandalone, pickerAccept } from '../platform/ios';
import { ThemeButton } from './theme';
import { isNative } from '../platform/native';
import { bioErrorMessage } from './bioMessages';
import { createVault, finishPasswordRestore, hasVault, openDemo, restoreBackup, unlockVault, verifyPin, wipeDevice, type SaveCb, type Session } from './session';
import { PROFILE_COLORS, findByUser, initials, listProfiles, newProfileId, profileUser, selectProfile, uniqueUser, type Profile } from '../storage/profiles';
import { normalizeUser, passwordProblem, suggestPassword, userFromName } from '../crypto/password';
import { AccountCancelledError, NoSavedPasswordError, googleAtCreate, googleAvailable, googleToken, passwordManagerAvailable, preloadGoogle, savePassword, savedPassword } from '../platform/account';
import { downloadFile, listFiles } from '../platform/drive';
import { restoreChoices, type DriveBackupChoice } from '../domain/driveFiles';
import { attachDrive } from './driveSync';
import { currentProfile, setCurrentProfile } from '../storage/idb';
import { NotAVaultError, WrongPinError, isPasswordBackup } from '../crypto/vault';
import { readDeviceBackup } from '../platform/deviceBackup';
import { NoRecoveryError, WrongRecoveryCodeError, hasRecovery, pinFromRecovery } from '../crypto/recovery';

type Mode = 'unlock' | 'create' | 'restore' | 'device' | 'forgot' | 'newpin' | 'delete';

export function LockScreen({ hasData: initialHas, onOpen: open, onSave }: { hasData: boolean; onOpen: (s: Session) => void; onSave: SaveCb }) {
  // profili del telefono: ognuno con il suo archivio e il suo PIN
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [cur, setCur] = useState(currentProfile());
  const [hasData, setHasData] = useState(initialHas);
  // profilo nuovo in preparazione: si torna a questo se si annulla
  const [newFrom, setNewFrom] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(PROFILE_COLORS[0]);
  // nome utente: quello del profilo scelto; il gestore password lo abbina alla password salvata
  const [user, setUser] = useState('');
  const [userEdited, setUserEdited] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [savePw, setSavePw] = useState(true);
  const [useDrive, setUseDrive] = useState(true);
  // backup trovati su Google Drive (ripristino)
  const [driveList, setDriveList] = useState<DriveBackupChoice[] | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveNote, setDriveNote] = useState<string | null>(null);
  useEffect(() => preloadGoogle(), []);
  useEffect(() => {
    void listProfiles().then((l) => {
      setProfiles(l);
      const p = l.find((x) => x.id === currentProfile());
      if (p) setUser(profileUser(p));
    });
  }, []);
  const [mode, setMode] = useState<Mode>(initialHas ? 'unlock' : 'create');
  const onOpen = (s: Session) => {
    void selectProfile(currentProfile()).finally(() => open(s));
  };
  async function pick(id: string) {
    setError(null);
    setNewFrom(null);
    setCurrentProfile(id);
    setCur(id);
    setFound(null);
    const p = (await listProfiles()).find((x) => x.id === id);
    setUser(p ? profileUser(p) : '');
    const has = await hasVault().catch(() => false);
    setHasData(has);
    setMode(has ? 'unlock' : 'create');
    setPin('');
    setPin2('');
  }
  async function addProfile() {
    const id = await newProfileId();
    setNewFrom(cur);
    setCurrentProfile(id);
    setCur(id);
    setHasData(false);
    setFound(null);
    setBio(false);
    setName('');
    setUser('');
    setUserEdited(false);
    setColor(PROFILE_COLORS[profiles.length % PROFILE_COLORS.length]);
    setError(null);
    setMode('create');
  }
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // impronta in corso: blocca solo il suo pulsante, il PIN resta sempre usabile
  const [bioBusy, setBioBusy] = useState(false);
  const [bio, setBio] = useState(false);
  // impronta non ancora attiva ma possibile: si propone di attivarla insieme al PIN
  const [bioAvail, setBioAvail] = useState(false);
  const [useBio, setUseBio] = useState(true);
  // app reinstallata o telefono nuovo: Android ha rimesso la copia automatica dell'archivio
  const [found, setFound] = useState<{ bytes: Uint8Array; savedAt: string | null } | null>(null);
  // PIN dimenticato: archivio aperto col codice di recupero o con l'impronta, in attesa del PIN nuovo
  const [pending, setPending] = useState<(Session & { needsPin?: boolean }) | null>(null);
  // il file di backup scelto è protetto dalla password dei backup (non dal PIN)
  const [pwFile, setPwFile] = useState(false);
  const [code, setCode] = useState('');
  const [hasCode, setHasCode] = useState(false);
  useEffect(() => { if (hasData) void hasRecovery().then(setHasCode); }, [hasData, cur]);

  async function recoverWithCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const p = await pinFromRecovery(code);
      setPending(await unlockVault(p, onSave));
      setCode('');
      setMode('newpin');
    } catch (err) {
      if (err instanceof WrongRecoveryCodeError) setError('Codice di recupero errato: controlla le lettere e riprova.');
      else if (err instanceof NoRecoveryError) setError(err.message);
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function recoverWithBio() {
    setError(null);
    setBioBusy(true);
    try {
      const p = await pinFromBiometric();
      setPending(await unlockVault(p, onSave));
      setMode('newpin');
    } catch (err) {
      const m = bioErrorMessage(err, false);
      if (m) setError(m);
    } finally {
      setBioBusy(false);
    }
  }

  async function saveNewPin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const problem = passwordProblem(pin);
    if (problem) return setError(problem);
    if (pin !== pin2) return setError('Le due password non coincidono.');
    if (!pending) return;
    setBusy(true);
    try {
      if (pending.needsPin) await finishPasswordRestore(pending, pin);
      else await pending.changePin(pin);
      if (savePw && passwordManagerAvailable()) await savePassword(userOf(), pin);
      if (appLike() && bioAvail && useBio) await enableBiometric(pin).catch(() => undefined);
      onOpen(pending);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setPin('');
      setPin2('');
    }
  }

  useEffect(() => {
    if (hasData || newFrom) return;
    void readDeviceBackup().then((b) => {
      if (!b) return;
      setFound(b);
      setMode('device');
    });
  }, [hasData, newFrom]);

  useEffect(() => {
    void biometricAvailable().then(setBioAvail).catch(() => setBioAvail(false));
  }, []);

  useEffect(() => {
    if (!hasData) { setBio(false); return; }
    let alive = true;
    void biometricEnabled().then((on) => {
      if (!alive) return;
      setBio(on);
      if (!on) return;
      (document.activeElement as HTMLElement | null)?.blur();
      // nell'app Android (e su iPhone con Face ID) il sensore si apre da solo, come nelle app delle banche
      if (appLike()) void unlockWithBio(true);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasData, cur]);

  // tornando nell'app con la schermata di sblocco aperta, l'impronta si richiede da sola (solo Android:
  // su iPhone iOS vuole un tocco). Se è già aperta, pinFromBiometric non ne apre una seconda.
  const autoAgain = bio && mode === 'unlock' && isNative();
  useEffect(() => {
    if (!autoAgain) return;
    // solo dopo un vero passaggio in sottofondo (più di un secondo): un attimo di "nascosta" mentre si chiude
    // la finestra dell'impronta non deve riaprirla dopo che si è scelto «Usa il PIN»
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 1000) void unlockWithBio(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAgain]);

  async function unlockWithBio(auto = false) {
    setError(null);
    setBioBusy(true);
    try {
      const p = await pinFromBiometric();
      onOpen(await unlockVault(p, onSave));
    } catch (err) {
      if (err instanceof BiometricUnsupportedError) setBio(false);
      // su iPhone l'apertura automatica può essere rifiutata da iOS: resta il pulsante, senza messaggi
      const m = auto && isIOS() && err instanceof BiometricCancelledError ? null : bioErrorMessage(err, true);
      if (m) setError(m);
    } finally {
      setBioBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === 'create') {
      const problem = passwordProblem(pin);
      if (problem) return setError(problem);
      if (pin !== pin2) return setError('Le due password non coincidono.');
      if (!normalizeUser(newUser())) return setError('Scegli un nome utente.');
      if (findByUser(profiles.filter((x) => x.id !== cur), newUser())) return setError('Questo nome utente c’è già su questo telefono: scegline un altro.');
    }
    if (mode === 'unlock' && normalizeUser(user)) {
      // nome utente di un altro profilo (scritto a mano o dal gestore password): si apre quello
      const other = findByUser(profiles, user);
      if (!other) return setError('Su questo telefono non c’è un profilo con questo nome utente.');
      if (other.id !== cur) {
        setCurrentProfile(other.id);
        setCur(other.id);
      }
    }
    if (mode === 'restore' && !file) return setError('Scegli il file di backup.');
    cancelBiometric();
    if (mode === 'create' && found && !window.confirm('Iniziando da zero, la copia trovata sul telefono verrà sostituita dal nuovo archivio. Continuare?')) return;
    setBusy(true);
    const p = pin;
    try {
      let s: Session;
      if (mode === 'unlock') s = await unlockVault(p, onSave);
      else if (mode === 'create') s = await createVault(p, onSave, { name: name.trim() || 'Il mio profilo', color, user: uniqueUser(profiles.filter((x) => x.id !== cur), newUser()) });
      else if (mode === 'device') s = await restoreBackup(found!.bytes, p, onSave);
      else {
        const r = await restoreBackup(new Uint8Array(await file!.arrayBuffer()), p, onSave);
        if (r.needsPin) {
          // backup con password: si sceglie subito il PIN di questo telefono
          setPending(r);
          setMode('newpin');
          return;
        }
        s = r;
      }
      await afterOpen(s, p, mode === 'create');
      onOpen(s);
    } catch (err) {
      if (err instanceof WrongPinError) setError(mode === 'restore' && pwFile ? 'Password del backup errata.' : 'Password errata.');
      else if (err instanceof NotAVaultError) setError('Questo file non è un backup dell’app.');
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setPin('');
      setPin2('');
    }
  }

  const offerBio = appLike() && bioAvail && !(bio && mode === 'unlock');
  const newUser = () => (userEdited ? user : user || userFromName(name));
  const userOf = () => normalizeUser(user) || newUser();

  /**
   * Dopo l'accesso: password nel gestore del telefono (solo se nuova), impronta, Google Drive.
   * Nulla di questo blocca l'ingresso: se uno passaggio non va o si annulla, si entra lo stesso.
   */
  async function afterOpen(s: Session, password: string, created: boolean) {
    if (created && savePw && passwordManagerAvailable()) await savePassword(normalizeUser(newUser()), password);
    // se l'impronta non va o viene annullata si entra lo stesso: si può riattivare da Altro › Backup e sicurezza
    if (offerBio && useBio) await enableBiometric(password).catch(() => undefined);
    if (created && useDrive && googleAvailable() && googleAtCreate()) {
      try {
        const email = await attachDrive(s)!.link();
        window.dispatchEvent(new CustomEvent('quadra-note', { detail: `Backup automatico su Google Drive attivo (${email}).` }));
      } catch (e) {
        if (!(e instanceof AccountCancelledError)) window.dispatchEvent(new CustomEvent('quadra-error', { detail: `Google Drive non collegato: ${e instanceof Error ? e.message : String(e)}. Puoi farlo da Altro › Backup.` }));
      }
    }
  }

  /** "Usa la password salvata": il gestore password del telefono restituisce nome utente e password. */
  async function useSaved() {
    setError(null);
    cancelBiometric();
    setBusy(true);
    try {
      const c = await savedPassword();
      const list = await listProfiles();
      const p = findByUser(list, c.username) ?? (list.length === 1 ? list[0] : undefined);
      if (!p) throw new Error(`Nessun profilo «${c.username}» su questo telefono.`);
      setCurrentProfile(p.id);
      setCur(p.id);
      setUser(profileUser(p));
      onOpen(await unlockVault(c.password, onSave));
    } catch (err) {
      if (err instanceof AccountCancelledError) return;
      if (err instanceof WrongPinError) setError('La password salvata non apre questo profilo: forse l’hai cambiata. Scrivila a mano.');
      else if (err instanceof NoSavedPasswordError) setError(err.message);
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  /** Ripristino: per primi i backup su Google Drive. */
  async function openDrive() {
    setError(null);
    setDriveNote(null);
    setDriveBusy(true);
    try {
      const t = await googleToken(true, null);
      setDriveToken(t);
      const list = restoreChoices(await listFiles(t));
      setDriveList(list);
      if (!list.length) setDriveNote('Su questo account Google non ci sono backup di Quadra.');
    } catch (err) {
      if (!(err instanceof AccountCancelledError)) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDriveBusy(false);
    }
  }

  async function chooseDrive(c: DriveBackupChoice) {
    if (!driveToken) return;
    setError(null);
    setDriveBusy(true);
    try {
      const bytes = await downloadFile(driveToken, c.id);
      setFile(new File([bytes as BlobPart], `quadra-drive-${(c.modifiedTime ?? '').slice(0, 10)}.finbak`));
      setPwFile(isPasswordBackup(bytes));
      setDriveNote(`Scelto: ${c.profile}, ${driveWhen(c)}. Ora scrivi la password del backup.`);
      setDriveList(null);
      setPin('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDriveBusy(false);
    }
  }

  async function wipe() {
    const ok = window.prompt(profiles.length > 1 ? 'I dati di questo profilo verranno cancellati per sempre (gli altri profili restano). Scrivi CANCELLA per confermare.' : 'Tutti i dati su questo telefono verranno cancellati per sempre. Scrivi CANCELLA per confermare.');
    if (ok !== 'CANCELLA') return;
    await wipeDevice();
    const rest = await listProfiles();
    setProfiles(rest);
    if (rest.length) await pick(rest[0].id);
    else setMode('create');
  }

  const pwField = (label: string, value: string, set: (v: string) => void, auto: string, opts: { focus?: boolean; name?: string } = {}) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="pw-row">
        <input
          type={showPw ? 'text' : 'password'}
          name={opts.name ?? 'password'}
          autoComplete={auto}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(e) => set(e.target.value)}
          autoFocus={opts.focus}
        />
        <button type="button" className="icon-btn pw-eye" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Nascondi la password' : 'Mostra la password'}>
          {showPw ? <EyeOff size={18} strokeWidth={1.7} /> : <Eye size={18} strokeWidth={1.7} />}
        </button>
      </span>
    </label>
  );
  const userField = (create: boolean) => (
    <label className="field">
      <span className="field-label">Nome utente</span>
      <input
        name="username"
        value={create ? newUser() : user}
        onChange={(e) => { setUser(e.target.value); if (create) setUserEdited(true); }}
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={40}
        placeholder={create ? 'es. anna.rossi' : undefined}
      />
    </label>
  );
  const suggestBtn = (
    <button type="button" className="link small pw-suggest" onClick={() => { const p = suggestPassword(); setPin(p); setPin2(p); setShowPw(true); }}>
      <KeyRound size={14} strokeWidth={1.8} /> Suggerisci una password efficace
    </button>
  );
  // elimina il profilo scelto, confermando con la sua password (l'ultimo profilo non si elimina da qui)
  async function deleteProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (profiles.length < 2) return setError('È l’unico profilo sul telefono: non si può eliminare.');
    setBusy(true);
    try {
      if (!(await verifyPin(pin))) return setError('Password errata.');
      await wipeDevice();
      const rest = await listProfiles();
      setProfiles(rest);
      if (rest.length) {
        await selectProfile(rest[0].id);
        await pick(rest[0].id);
      } else setMode('create');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setPin('');
    }
  }
  const curName = profiles.find((p) => p.id === cur)?.name ?? 'questo profilo';

  return (
    <main className="lock">
      <ThemeButton className="lock-theme" />
      <div className="lock-card">
        <div className="lock-logo" aria-hidden="true" />
        <h1>Quadra</h1>
        {isIOS() && !isStandalone() && (
          <p className="warn ios-install">
            <strong>Installa Quadra sull&rsquo;iPhone:</strong> tocca <strong>Condividi</strong> <span aria-hidden="true">(il quadrato con la freccia)</span>, poi <strong>Aggiungi alla schermata Home</strong>, e apri Quadra dall&rsquo;icona. I dati creati qui in Safari restano in Safari e non passano all&rsquo;app.
          </p>
        )}
        {profiles.length > 0 && (
          <div className="profile-row" role="group" aria-label="Profili">
            {profiles.map((p) => (
              <button key={p.id} type="button" className={`profile-pick ${p.id === cur && !newFrom ? 'on' : ''}`} aria-pressed={p.id === cur && !newFrom} onClick={() => void pick(p.id)} disabled={busy}>
                <span className="avatar" style={{ background: p.color }}>{initials(p.name)}</span>
                <span className="profile-name">{p.name}</span>
              </button>
            ))}
            <button type="button" className={`profile-pick ${newFrom ? 'on' : ''}`} onClick={() => void addProfile()} disabled={busy || !!newFrom} aria-label="Nuovo profilo">
              <span className={`avatar ${newFrom ? '' : 'add'}`} style={newFrom ? { background: color } : undefined}>{newFrom ? initials(name || '+') : '+'}</span>
              <span className="profile-name">{newFrom ? name || 'Nuovo' : 'Nuovo'}</span>
            </button>
          </div>
        )}
        {profiles.length === 0 && <p className="muted">I tuoi dati restano su questo telefono, cifrati.</p>}
        {mode === 'device' && found && (
          <p className="ok-note">
            Ho trovato una copia dei tuoi dati{found.savedAt ? ` del ${new Date(found.savedAt).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}` : ''}, rimessa dal backup del telefono. Inserisci la password (o il PIN) per riaprirla.
          </p>
        )}
        {bio && mode === 'unlock' && (
          <>
            <button type="button" className="btn primary wide bio-btn" disabled={busy || bioBusy} onClick={() => void unlockWithBio()}>
              <Ic i={isIOS() ? ScanFace : Fingerprint} /> Sblocca {bioWith()}
            </button>
            <p className="muted small or">oppure con la password</p>
          </>
        )}
        {mode === 'forgot' && (
          <>
            <h2 className="lock-sub">Password dimenticata</h2>
            {bio && (
              <>
                <button type="button" className="btn primary wide bio-btn" disabled={busy || bioBusy} onClick={() => void recoverWithBio()}>
                  <Ic i={isIOS() ? ScanFace : Fingerprint} /> Entra {bioWith()} e cambia password
                </button>
                <p className="muted small or">oppure</p>
              </>
            )}
            {hasCode ? (
              <form onSubmit={recoverWithCode}>
                <label className="field">
                  <span className="field-label">Codice di recupero</span>
                  <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" autoCapitalize="characters" autoComplete="off" spellCheck={false} />
                </label>
                {error && <p className="error" role="alert">{error}</p>}
                <button className={bio ? 'btn wide' : 'btn primary wide'} disabled={busy || code.replace(/[^0-9A-Z]/gi, '').length < 20}>{busy ? 'Attendi…' : 'Continua'}</button>
              </form>
            ) : (
              <>
                {error && <p className="error" role="alert">{error}</p>}
                {!bio && <p className="warn">Su questo telefono non c&rsquo;è un codice di recupero né {isIOS() ? 'Face ID attivo' : 'l’impronta attiva'}. Puoi ripristinare un backup di cui ricordi la password, oppure ricominciare da zero.</p>}
              </>
            )}
          </>
        )}
        {mode === 'newpin' && (
          <form onSubmit={saveNewPin}>
            <h2 className="lock-sub">{pending?.needsPin ? 'Scegli la password di questo telefono' : 'Scegli una password nuova'}</h2>
            {pending?.needsPin && <p className="ok-note small">Backup aperto con la password dei backup. Ora scegli la password per aprire Quadra su questo telefono: i dati si salvano qui solo dopo.</p>}
            <input type="text" name="username" autoComplete="username" value={userOf()} readOnly hidden />
            {pwField('Password nuova', pin, setPin, 'new-password', { focus: true })}
            {suggestBtn}
            {pwField('Ripeti la password', pin2, setPin2, 'new-password', { name: 'password2' })}
            {passwordManagerAvailable() && (
              <label className="check"><input type="checkbox" checked={savePw} onChange={(e) => setSavePw(e.target.checked)} /> Salvala nel gestore password {isNative() ? 'del telefono' : 'del browser'}</label>
            )}
            {appLike() && bioAvail && (
              <label className="check"><input type="checkbox" checked={useBio} onChange={(e) => setUseBio(e.target.checked)} /> Apri {bioWith()}</label>
            )}
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn primary wide" disabled={busy}>{busy ? 'Attendi…' : 'Salva la password ed entra'}</button>
          </form>
        )}
        {mode === 'delete' && (
          <form onSubmit={(e) => void deleteProfile(e)}>
            <h2 className="lock-sub">Elimina {curName}</h2>
            <p className="warn">Il profilo <strong>{curName}</strong> verrà cancellato per sempre da questo telefono: conti, movimenti, piani e impostazioni. Gli altri profili restano.</p>
            <label className="field">
              <span className="field-label">Password di {curName}, per confermare</span>
              <input type="password" autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn danger wide" disabled={busy || !pin}>{busy ? 'Attendi…' : 'Elimina per sempre'}</button>
            <p className="muted small">Password dimenticata? Torna indietro e usa &ldquo;Ho dimenticato la password&rdquo;: da lì puoi eliminarlo anche senza.</p>
          </form>
        )}
        {mode === 'unlock' && passwordManagerAvailable() && (
          <button type="button" className="btn wide pw-saved" disabled={busy} onClick={() => void useSaved()}>
            <KeyRound size={16} strokeWidth={1.8} /> Usa la password salvata
          </button>
        )}
        {mode !== 'forgot' && mode !== 'newpin' && mode !== 'delete' && <form onSubmit={submit}>
          {mode === 'restore' && googleAvailable() && (
            <div className="drive-restore">
              <button type="button" className={file ? 'btn wide' : 'btn primary wide'} disabled={busy || driveBusy} onClick={() => void openDrive()}>
                <Cloud size={16} strokeWidth={1.8} /> {driveBusy ? 'Attendi…' : 'Cerca i backup su Google Drive'}
              </button>
              {driveList && driveList.length > 0 && (
                <ul className="drive-list">
                  {driveList.map((c) => (
                    <li key={c.id}>
                      <button type="button" className="row" onClick={() => void chooseDrive(c)} disabled={driveBusy}>
                        <div>
                          <div className="row-title">{c.profile}</div>
                          <div className="row-sub">{c.kind === 'current' ? 'Ultimo salvataggio' : 'Copia del giorno'} · {driveWhen(c)}</div>
                        </div>
                        <span className="chev">›</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {driveNote && <p className="ok-note small">{driveNote}</p>}
              <p className="muted small or">oppure da un file</p>
            </div>
          )}
          {mode === 'restore' && (
            <label className="field">
              <span className="field-label">File di backup (.finbak)</span>
              <input type="file" accept={pickerAccept('.finbak,application/octet-stream')} onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setFile(f);
                setPwFile(false);
                if (f) void f.slice(0, 64).arrayBuffer().then((b) => setPwFile(isPasswordBackup(new Uint8Array(b))), () => setPwFile(false));
              }} />
            </label>
          )}
          {mode === 'create' && (
            <>
              <label className="field">
                <span className="field-label">Il tuo nome</span>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Anna" autoComplete="nickname" maxLength={30} />
              </label>
              {userField(true)}
              <div className="field" role="group" aria-label="Colore del profilo">
                <span className="field-label">Colore</span>
                <div className="color-row">
                  {PROFILE_COLORS.map((c) => (
                    <button key={c} type="button" className={`color-dot ${c === color ? 'on' : ''}`} style={{ background: c }} aria-label={`Colore ${c}`} aria-pressed={c === color} onClick={() => setColor(c)} />
                  ))}
                </div>
              </div>
            </>
          )}
          {mode === 'unlock' && userField(false)}
          {pwField(
            mode === 'create' ? 'Scegli una password' : mode === 'restore' && pwFile ? 'Password dei backup' : mode === 'restore' || mode === 'device' ? 'Password (o PIN) del backup' : 'Password',
            pin,
            setPin,
            mode === 'create' ? 'new-password' : mode === 'unlock' ? 'current-password' : 'off',
            { focus: !bio && mode !== 'create' },
          )}
          {mode === 'unlock' && <p className="muted small pw-legacy">Se hai creato il profilo prima della versione 1.11, la password è il tuo PIN.</p>}
          {mode === 'create' && (
            <>
              {suggestBtn}
              {pwField('Ripeti la password', pin2, setPin2, 'new-password', { name: 'password2' })}
              {passwordManagerAvailable() && (
                <label className="check"><input type="checkbox" checked={savePw} onChange={(e) => setSavePw(e.target.checked)} /> Salva nome utente e password nel gestore password {isNative() ? 'del telefono' : 'del browser'}</label>
              )}
              {googleAvailable() && googleAtCreate() && (
                <label className="check"><input type="checkbox" checked={useDrive} onChange={(e) => setUseDrive(e.target.checked)} /> Backup automatico su Google Drive (ti chiedo l&rsquo;accesso a Google)</label>
              )}
              <p className="muted small">Dopo ti do un codice di recupero: serve se dimentichi la password.</p>
            </>
          )}
          {offerBio && (
            <label className="check">
              <input type="checkbox" checked={useBio} onChange={(e) => setUseBio(e.target.checked)} /> Le prossime volte apri {bioWith()}
            </label>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <button className={bio && mode === 'unlock' ? 'btn wide' : 'btn primary wide'} disabled={busy}>
            {busy ? 'Attendi…' : mode === 'create' ? (profiles.length ? 'Crea il profilo' : 'Crea il mio archivio') : mode === 'restore' ? 'Ripristina' : mode === 'device' ? 'Riapri i miei dati' : 'Sblocca'}
          </button>
        </form>}
        <div className="lock-links">
          {mode === 'create' && !profiles.length && googleAvailable() && <button className="link" onClick={() => { setMode('restore'); void openDrive(); }}>Hai già usato Quadra? Ritrova i tuoi dati con Google</button>}
          {mode !== 'restore' && mode !== 'newpin' && mode !== 'delete' && <button className="link" onClick={() => setMode('restore')}>Ripristina da un backup{googleAvailable() ? ' (Google Drive o file)' : ' (file)'}</button>}
          {mode === 'restore' && <button className="link" onClick={() => setMode(hasData ? 'unlock' : found ? 'device' : 'create')}>Indietro</button>}
          {mode === 'device' && <button className="link" onClick={() => setMode('create')}>Inizia da zero</button>}
          {mode === 'create' && newFrom && <button className="link" onClick={() => void pick(newFrom)}>Annulla</button>}
          {mode === 'create' && !profiles.length && <button className="link" disabled={busy} onClick={() => { setError(null); void openDemo(onSave).then(open, (e: unknown) => setError(`Dati di esempio non aperti: ${e instanceof Error ? e.message : String(e)}`)); }}>Prima dai un&rsquo;occhiata con dati di esempio</button>}
          {mode === 'create' && found && <button className="link" onClick={() => setMode('device')}>Riapri la copia trovata</button>}
          {hasData && mode === 'unlock' && <button className="link" onClick={() => { setError(null); setMode('forgot'); }}>Ho dimenticato la password</button>}
          {mode === 'forgot' && <button className="link" onClick={() => { setError(null); setMode('unlock'); }}>Indietro</button>}
          {hasData && mode === 'unlock' && profiles.length > 1 && <button className="link danger" onClick={() => { setError(null); setPin(''); setMode('delete'); }}>Elimina questo profilo</button>}
          {mode === 'delete' && <button className="link" onClick={() => { setError(null); setPin(''); setMode('unlock'); }}>Indietro</button>}
          {mode === 'forgot' && <button className="link danger" onClick={wipe}>{profiles.length > 1 ? 'Cancella questo profilo' : 'Ricomincia da zero (cancella tutto)'}</button>}
        </div>
        {hasData && mode === 'restore' && <p className="warn">Il ripristino sostituisce i dati attuali di questo telefono.</p>}
      </div>
    </main>
  );
}



function driveWhen(c: DriveBackupChoice): string {
  if (c.kind === 'daily' && c.day) return new Date(`${c.day}T12:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
  return c.modifiedTime ? new Date(c.modifiedTime).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '';
}
