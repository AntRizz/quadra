import { useEffect, useState } from 'react';
import { ThemePicker } from './theme';
import { BiometricCancelledError, BiometricUnsupportedError, biometricAvailable, biometricEnabled, disableBiometric, enableBiometric } from '../crypto/biometric';
import { AccountSelect, CategorySelect, Empty, Field, Segmented, Sheet, Toggle, inputToCents, useApp, useQuery, Help } from './common';
import { hapticSelect, hapticsOn, setHapticsOn } from '../platform/haptics';
import * as repo from '../domain/repo';
import { ExportCard } from './ExportData';
import { startTour } from './Tour';
import { openWhatsNew } from './WhatsNew';
import { backupPasswordProblem, currentUser, deleteOpenProfile, downloadBytes, openOrDownload, renameProfile, verifyPin } from './session';
import { currentDrive, onDriveChange, type DriveStatus } from './driveSync';
import { AccountCancelledError, googleAvailable, openNotificationSettings, passwordManagerAvailable, preloadGoogle, savePassword } from '../platform/account';
import { normalizeUser, passwordProblem, suggestPassword } from '../crypto/password';
import { calendarIcs } from '../domain/planRepo';
import { PROFILE_COLORS, findByUser, initials, listProfiles } from '../storage/profiles';
import { currentProfile } from '../storage/idb';
import { todayIso } from '../domain/dates';
import type { Direction, MatchType } from '../domain/types';
import { isNative } from '../platform/native';
import { bioName, bioThe, bioWith, isIOS, isStandalone } from '../platform/ios';
import { adsActive, privacyOptions } from '../platform/ads';
import { AdFreeCard } from './NativeShell';
import { feedbackText, openWhatsApp, reportProblem, shareFeedback } from '../platform/support';
import { dailyReminderIcs, dailyReminderWanted, setDailyReminderWanted } from '../domain/dailyReminder';
import { askNotificationPermission, notificationPermission, notificationsSupported, notificationsWanted, setNotificationsWanted, syncNotifications, testNotification } from '../platform/notify';
import { APP_VERSION } from '../version';
import { CatTile } from './icons';
import { PeriodReport } from './PeriodReport';
import { ChevronRight, Cloud, Compass, FileBarChart, FileText, Gift, KeyRound, LifeBuoy, MessageCircle, Send, Share2, ShieldCheck, Tags, Trash2, Wand2 } from 'lucide-react';

export type MoreView = 'menu' | 'regole' | 'categorie' | 'backup' | 'legale' | 'feedback' | 'report';

export function More({ initialView = 'menu' }: { initialView?: MoreView }) {
  const [view, setView] = useState<MoreView>(initialView);
  const { db, toast } = useApp();
  async function report() {
    const how = await reportProblem(db.getMeta('schema_version'));
    if (how === 'copy') toast('Testo della segnalazione copiato: incollalo in una email all’assistenza.');
  }
  if (view === 'regole') return <Rules back={() => setView('menu')} />;
  if (view === 'categorie') return <Categories back={() => setView('menu')} />;
  if (view === 'backup') return <Backup back={() => setView('menu')} onReport={() => setView('report')} />;
  if (view === 'legale') return <Legal back={() => setView('menu')} />;
  if (view === 'feedback') return <Feedback back={() => setView('menu')} />;
  if (view === 'report') return <PeriodReport back={() => setView('menu')} />;
  return (
    <section className="page">
      <h1>Altro</h1>
      <ProfileCard />
      <h3 className="menu-group">Sicurezza e dati</h3>
      <ul className="list card menu">
        <li><button className="row" onClick={() => setView('report')}><span className="menu-ico"><FileBarChart size={18} strokeWidth={1.6} /></span><div className="row-title">Report (PDF ed Excel)</div><span className="chev">›</span></button></li>
        <li><button className="row" onClick={() => setView('backup')}><span className="menu-ico"><ShieldCheck size={18} strokeWidth={1.6} /></span><div className="row-title">Backup, password e {bioName()}</div><span className="chev">›</span></button></li>
        <li><button className="row" onClick={() => setView('legale')}><span className="menu-ico"><FileText size={18} strokeWidth={1.6} /></span><div className="row-title">Privacy e note legali</div><span className="chev">›</span></button></li>
        {adsActive() && <li><button className="row" onClick={() => void privacyOptions()}><span className="menu-ico"><ShieldCheck size={18} strokeWidth={1.6} /></span><div className="row-title">Consenso per la pubblicità</div><span className="chev">›</span></button></li>}
      </ul>
      {adsActive() && (
        <>
          <h3 className="menu-group">Quadra senza pubblicità</h3>
          <AdFreeCard />
        </>
      )}
      <h3 className="menu-group">Organizzazione</h3>
      <ul className="list card menu">
        <li><button className="row" onClick={() => setView('categorie')}><span className="menu-ico"><Tags size={18} strokeWidth={1.6} /></span><div className="row-title">Categorie</div><span className="chev">›</span></button></li>
        <li><button className="row" onClick={() => setView('regole')}><span className="menu-ico"><Wand2 size={18} strokeWidth={1.6} /></span><div className="row-title">Regole automatiche</div><span className="chev">›</span></button></li>
      </ul>
      <h3 className="menu-group">Aspetto</h3>
      <div className="card"><ThemePicker />{isNative() && <HapticsToggle />}</div>
      <h3 className="menu-group">Assistenza</h3>
      <ul className="list card menu">
        <li><button className="row" onClick={startTour}><span className="menu-ico"><Compass size={18} strokeWidth={1.6} /></span><div className="row-title">Guida introduttiva</div><span className="chev">›</span></button></li>
        <li><button className="row" onClick={openWhatsNew}><span className="menu-ico"><Gift size={18} strokeWidth={1.6} /></span><div className="row-title">Novità della versione</div><span className="chev">›</span></button></li>
        <li><button className="row" onClick={() => setView('feedback')}><span className="menu-ico"><MessageCircle size={18} strokeWidth={1.6} /></span><div className="row-title">Manda un feedback</div><span className="chev">›</span></button></li>
        <li><button className="row" onClick={() => void report()}><span className="menu-ico"><LifeBuoy size={18} strokeWidth={1.6} /></span><div className="row-title">Segnala un problema</div><span className="chev">›</span></button></li>
      </ul>
      <p className="muted small center">Versione {APP_VERSION} · i dati restano su questo dispositivo</p>
    </section>
  );
}

/** Feedback dei tester: scrivono, premono invia e scelgono in WhatsApp a chi mandarlo. */
function Feedback({ back }: { back: () => void }) {
  const { db, toast } = useApp();
  const [text, setText] = useState('');
  const ready = text.trim().length > 0;
  const full = () => feedbackText(text, db.getMeta('schema_version'));
  function send() {
    if (!ready) return;
    openWhatsApp(full());
  }
  async function other() {
    if (!ready) return;
    const how = await shareFeedback(full());
    if (how === 'copy') toast('Testo copiato: incollalo dove vuoi.');
  }
  return (
    <section className="page">
      <Back onClick={back} title="Manda un feedback" />
      <div className="feedback-box card">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Scrivi qui: cosa ti piace, cosa non funziona, cosa manca…"
          rows={6}
          aria-label="Il tuo feedback"
          autoFocus
        />
        <button className="feedback-send" onClick={send} disabled={!ready} aria-label="Invia con WhatsApp" title="Invia con WhatsApp">
          <Send size={20} strokeWidth={1.8} />
        </button>
      </div>
      <p className="small muted">Si apre WhatsApp: scegli a chi mandarlo. In fondo al messaggio aggiungiamo solo versione dell&rsquo;app e modello del telefono, mai i tuoi conti o movimenti.</p>
      <button className="btn ghost small" onClick={() => void other()} disabled={!ready}><Share2 size={14} strokeWidth={1.8} /> Usa un&rsquo;altra app</button>
    </section>
  );
}

/** Profilo aperto: nome e colore, e il passaggio a un altro profilo dello stesso telefono. */
function ProfileCard() {
  const { session, lock, toast } = useApp();
  const info = useQuery((d) => {
    try { return JSON.parse(d.getMeta('profile') ?? 'null') as { name: string; color: string } | null; } catch { return null; }
  });
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState('');
  const [user, setUser] = useState('');
  const [color, setColor] = useState(PROFILE_COLORS[0]);
  // profili sul telefono: si può eliminare quello aperto solo se ce n'è almeno un altro
  const [count, setCount] = useState(0);
  useEffect(() => { void listProfiles().then((l) => setCount(l.length)).catch(() => undefined); }, [edit]);
  const [del, setDel] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function remove(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (!(await verifyPin(pin))) return setError('Password non corretta.');
      await deleteOpenProfile(session);
      lock();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setPin('');
    }
  }
  if (session.ephemeral || !info) return null;
  return (
    <>
      <div className="card profile-card">
        <span className="avatar big" style={{ background: info.color }}>{initials(info.name)}</span>
        <div className="profile-card-text">
          <div className="row-title">{info.name}</div>
          <div className="row-sub">{currentUser(session)}</div>
        </div>
        <button className="btn small ghost" onClick={() => { setName(info.name); setUser(currentUser(session)); setColor(info.color); setError(null); setEdit(true); }}>Modifica</button>
        <button className="btn small" onClick={lock}>Cambia</button>
      </div>
      {edit && (
        <Sheet title="Il tuo profilo" onClose={() => setEdit(false)}>
          <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} /></Field>
          <Field label="Nome utente" hint="Con questo entri e lo trova il gestore password. Se lo cambi, aggiorna anche la password salvata nel telefono.">
            <input value={user} onChange={(e) => setUser(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={40} />
          </Field>
          {error && !del && <p className="error">{error}</p>}
          <Field label="Colore" group>
            <div className="color-row">
              {PROFILE_COLORS.map((c) => (
                <button key={c} type="button" className={`color-dot ${c === color ? 'on' : ''}`} style={{ background: c }} aria-label={`Colore ${c}`} aria-pressed={c === color} onClick={() => setColor(c)} />
              ))}
            </div>
          </Field>
          <button className="btn primary wide" onClick={() => void (async () => {
            const u = normalizeUser(user);
            if (!u) return setError('Scegli un nome utente.');
            const others = (await listProfiles()).filter((p) => p.id !== currentProfile());
            if (findByUser(others, u)) return setError('Questo nome utente c’è già su questo telefono.');
            await renameProfile(session, { name, color, user: u });
            setEdit(false);
            toast('Profilo aggiornato.');
          })()}>Salva</button>
          {count > 1 ? (
            <button className="btn danger wide" style={{ marginTop: 8 }} onClick={() => { setEdit(false); setError(null); setPin(''); setDel(true); }}><Trash2 size={15} strokeWidth={1.8} /> Elimina questo profilo</button>
          ) : (
            <p className="small muted">È l&rsquo;unico profilo sul telefono: per eliminarlo creane prima un altro.</p>
          )}
        </Sheet>
      )}
      {del && (
        <Sheet title="Elimina profilo" onClose={() => setDel(false)}>
          <form onSubmit={(e) => void remove(e)}>
            <p className="warn">Il profilo <strong>{info.name}</strong> verrà cancellato per sempre da questo telefono: conti, movimenti, piani e impostazioni. Gli altri profili restano. Se vuoi tenerne una copia, fai prima un backup.</p>
            <Field label="Password di questo profilo, per confermare">
              <input type="password" inputMode="text" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
            </Field>
            {error && <p className="error">{error}</p>}
            <div className="row-actions">
              <button type="button" className="btn ghost" onClick={() => setDel(false)}>Annulla</button>
              <button type="submit" className="btn danger" disabled={busy || !pin}>Elimina per sempre</button>
            </div>
          </form>
        </Sheet>
      )}
    </>
  );
}

export function Back({ onClick, title }: { onClick: () => void; title: string }) {
  return (
    <div className="page-head">
      <button className="icon-btn" onClick={onClick} aria-label="Indietro">‹</button>
      <h1>{title}</h1>
      <span />
    </div>
  );
}

function Legal({ back }: { back: () => void }) {
  // sul sito in una scheda nuova; nell'app Android nella stessa finestra (le pagine hanno "Torna all'app")
  const legalLink = isNative() ? {} : { target: '_blank', rel: 'noopener' };
  return (
    <section className="page">
      <Back onClick={back} title="Privacy e note legali" />
      <div className="card">
        <h2>I tuoi dati</h2>
        <p className="small">Tutto quello che inserisci resta su questo dispositivo, cifrato con la tua password (AES-GCM 256). L&rsquo;app non invia i tuoi dati a nessun server e non usa statistiche d&rsquo;uso. Se colleghi Google Drive, Quadra vi salva il backup già cifrato, nel tuo account: né Google né chi ha creato l&rsquo;app può leggerlo. Unica eccezione: nell&rsquo;app Android gratuita il banner pubblicitario di Google raccoglie dati tecnici del telefono (come l&rsquo;ID pubblicità), mai i tuoi dati finanziari; con l&rsquo;abbonamento sparisce. Nessuno, nemmeno chi ha creato l&rsquo;app, può leggerli o recuperarli: fai backup regolari. Il file di backup è protetto dal PIN oppure, se la imposti in Backup e sicurezza, da una password dei backup più lunga: è la scelta più sicura se il file finisce in mani sbagliate.</p>
      </div>
      <div className="card">
        <h2>Stime fiscali</h2>
        <p className="small">IVA, imposte, contributi, IMU e F24 sono stime indicative con le regole dell&rsquo;anno indicato e i dati che inserisci. Non sono consulenza fiscale, finanziaria o legale e non sostituiscono il commercialista né la dichiarazione: controlla sempre le cifre prima di pagare.</p>
      </div>
      <ul className="list card">
        <li><a className="row" href="./privacy.html" {...legalLink}><div><div className="row-title">Informativa privacy</div><div className="row-sub">Quali dati tratta chi fornisce l&rsquo;app e quali no</div></div>›</a></li>
        <li><a className="row" href="./termini.html" {...legalLink}><div><div className="row-title">Termini d&rsquo;uso e licenza</div><div className="row-sub">Cosa fa l&rsquo;app, aggiornamenti, responsabilità</div></div>›</a></li>
      </ul>
    </section>
  );
}

function Rules({ back }: { back: () => void }) {
  const { db, toast } = useApp();
  const rules = useQuery((d) => repo.listRules(d));
  const [adding, setAdding] = useState(false);
  return (
    <section className="page">
      <Back onClick={back} title="Regole" />
      <div className="help-inline"><Help>Quando importi, ogni movimento viene confrontato con le regole in ordine di priorità. Se nessuna regola corrisponde, l&rsquo;app propone la categoria che hai usato più spesso per lo stesso esercente.</Help></div>
      <OwnerName />
      <div className="actions left">
        <button className="btn primary" onClick={() => setAdding(true)}>+ Nuova regola</button>
        <button className="btn" onClick={() => toast(`${repo.categorizeUncategorized(db)} movimenti categorizzati.`)}>Applica ai movimenti senza categoria</button>
      </div>
      {!rules.length && <Empty>Nessuna regola. Puoi crearle anche dal dettaglio di un movimento.</Empty>}
      <ul className="list card">
        {rules.map((r) => (
          <li key={r.id} className={`row ${r.enabled ? '' : 'archived'}`}>
            <div>
              <div className="row-title">Se la descrizione {r.match_type} &ldquo;{r.pattern}&rdquo;</div>
              <div className="row-sub">
                → {r.mark_transfer ? 'Giroconto' : r.category_label}
                {r.direction !== 'tutti' ? ` · solo ${r.direction}` : ''}
                {r.account_name ? ` · solo ${r.account_name}` : ''}
                {` · priorità ${r.priority}`}
              </div>
            </div>
            <div className="row-actions">
              {r.enabled ? <button className="btn small" onClick={() => toast(`Applicata a ${repo.applyRuleToExisting(db, r.id)} movimenti già presenti (le scelte fatte a mano restano).`)}>Applica ai vecchi</button> : null}
              <button className="btn small" onClick={() => repo.toggleRule(db, r.id, !r.enabled)}>{r.enabled ? 'Disattiva' : 'Attiva'}</button>
              <button className="btn small danger" onClick={() => window.confirm('Eliminare la regola?') && repo.deleteRule(db, r.id)}>Elimina</button>
            </div>
          </li>
        ))}
      </ul>
      {adding && <RuleEditor onClose={() => setAdding(false)} />}
    </section>
  );
}

function RuleEditor({ onClose }: { onClose: () => void }) {
  const { db, toast } = useApp();
  const [matchType, setMatchType] = useState<MatchType>('contiene');
  const [pattern, setPattern] = useState('');
  const [direction, setDirection] = useState<Direction>('tutti');
  const [category, setCategory] = useState<number | null>(null);
  const [transfer, setTransfer] = useState(false);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [priority, setPriority] = useState('100');
  const [manual, setManual] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reach = useQuery((d) => repo.ruleReach(d, {
    match_type: matchType, pattern, direction, category_id: transfer ? null : category, mark_transfer: transfer ? 1 : 0, account_id: accountId,
    amount_min_cents: min ? inputToCents(min) : null, amount_max_cents: max ? inputToCents(max) : null,
  }), [matchType, pattern, direction, category, transfer, accountId, min, max]);

  function save() {
    try {
      const id = repo.createRule(db, {
        match_type: matchType,
        pattern,
        direction,
        category_id: category,
        mark_transfer: transfer,
        account_id: accountId,
        amount_min_cents: min ? inputToCents(min) : null,
        amount_max_cents: max ? inputToCents(max) : null,
        priority: Number(priority) || 100,
      });
      const n = repo.applyRuleToExisting(db, id, manual);
      toast(`Regola salvata e applicata a ${n} movimenti già presenti.`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Sheet title="Nuova regola" onClose={onClose}>
      <div className="grid2">
        <Field label="Se la descrizione" group>
          <Segmented<MatchType> label="Se la descrizione" value={matchType} onChange={setMatchType} options={[{ value: 'contiene', label: 'contiene' }, { value: 'inizia', label: 'inizia con' }, { value: 'uguale', label: 'è uguale a' }]} />
        </Field>
        <Field label="Testo">
          <input value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="es. esselunga" />
        </Field>
      </div>
      <label className="check">
        <input type="checkbox" checked={transfer} onChange={(e) => setTransfer(e.target.checked)} /> È un giroconto tra miei conti (es. &ldquo;ricarica revolut&rdquo;)
      </label>
      {!transfer && (
        <Field label="Allora categoria">
          <CategorySelect value={category} onChange={setCategory} allowEmpty={false} />
        </Field>
      )}
      <details>
        <summary>Condizioni aggiuntive</summary>
        <Field label="Direzione" group>
          <Segmented<Direction> label="Direzione" value={direction} onChange={setDirection} options={[{ value: 'tutti', label: 'tutte' }, { value: 'uscite', label: 'uscite' }, { value: 'entrate', label: 'entrate' }]} />
        </Field>
        <Field label="Solo sul conto">
          <AccountSelect value={accountId} onChange={setAccountId} placeholder="Qualsiasi conto" />
        </Field>
        <div className="grid2">
          <Field label="Importo minimo (€)"><input inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} /></Field>
          <Field label="Importo massimo (€)"><input inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} /></Field>
        </div>
        <Field label="Priorità" hint="Numero più basso = controllata prima.">
          <input inputMode="numeric" value={priority} onChange={(e) => setPriority(e.target.value)} />
        </Field>
      </details>
      {pattern.trim() && (transfer || category) ? (
        <div className="notice small">
          Vale anche per <b>{reach.ids_free.length + reach.ids_manual.length}</b> movimenti già presenti
          {reach.ids_free.length + reach.ids_manual.length ? ` (${reach.uncategorized} senza categoria, ${reach.ids_free.length - reach.uncategorized} con categoria automatica, ${reach.ids_manual.length} scelti a mano)` : ''}
          {reach.same ? `; ${reach.same} sono già giusti` : ''}.
          {reach.ids_manual.length > 0 && (
            <label className="check"><input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} /> Cambia anche quelli che avevo scelto a mano ({reach.ids_manual.length})</label>
          )}
        </div>
      ) : null}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button className="btn primary" onClick={save}>Salva e applica</button>
      </div>
    </Sheet>
  );
}

function Categories({ back }: { back: () => void }) {
  const { db } = useApp();
  const cats = useQuery((d) => repo.listCategories(d));
  const groups = cats.filter((c) => c.parent_id == null);
  const [open, setOpen] = useState<{ id: number; name: string; group: string | null } | null>(null);
  function add(parentId: number, kind: 'uscita' | 'entrata') {
    const name = window.prompt('Nome della nuova voce');
    if (name?.trim()) repo.createCategory(db, name, parentId, kind);
  }
  function addGroup() {
    const name = window.prompt('Nome del nuovo gruppo');
    if (!name?.trim()) return;
    const kind = window.confirm('È un gruppo di ENTRATE? (Annulla = uscite)') ? 'entrata' : 'uscita';
    repo.createCategory(db, name, null, kind);
  }
  return (
    <section className="page">
      <Back onClick={back} title="Categorie" />
      <div className="actions left"><button className="btn" onClick={addGroup}>+ Nuovo gruppo</button></div>
      {groups.map((g) => (
        <div key={g.id} className="card">
          <div className="page-head">
            <h2>{g.name} <span className="muted small">{g.kind === 'entrata' ? 'entrate' : 'uscite'}</span></h2>
            <button className="link cat-rename" onClick={() => setOpen({ id: g.id, name: g.name, group: null })} aria-label={`Rinomina il gruppo ${g.name}`}>Rinomina</button>
          </div>
          <ul className="list">
            {cats.filter((c) => c.parent_id === g.id).map((c) => (
              <li key={c.id}>
                <button className="row cat-row" onClick={() => setOpen({ id: c.id, name: c.name, group: g.name })}>
                  <CatTile name={c.name} group={g.name} />
                  <div>
                    <div className="row-title">{c.name}</div>
                  {c.tax_tag && <div className="row-sub">possibile detrazione 730: {c.tax_tag}</div>}
                </div>
                  <ChevronRight size={18} strokeWidth={1.8} className="chev-ic" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button className="btn small" onClick={() => add(g.id, g.kind)}>+ Aggiungi voce</button>
        </div>
      ))}
      {open && <CategorySheet cat={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** Una voce (o un gruppo) aperta: si rinomina e, se è una voce, si elimina. */
function CategorySheet({ cat, onClose }: { cat: { id: number; name: string; group: string | null }; onClose: () => void }) {
  const { db } = useApp();
  const [name, setName] = useState(cat.name);
  function save() {
    if (!name.trim()) return;
    if (name.trim() !== cat.name) repo.renameCategory(db, cat.id, name);
    onClose();
  }
  function remove() {
    if (!window.confirm(`Eliminare "${cat.name}"? I movimenti resteranno senza categoria.`)) return;
    repo.deleteCategory(db, cat.id);
    onClose();
  }
  return (
    <Sheet title={cat.group ?? 'Gruppo'} onClose={onClose}>
      <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="actions">
        {cat.group && <button className="btn danger" onClick={remove}>Elimina</button>}
        <button className="btn primary" onClick={save} disabled={!name.trim()}>Salva</button>
      </div>
    </Sheet>
  );
}

function Backup({ back, onReport }: { back: () => void; onReport: () => void }) {
  const { session, lock, toast } = useApp();
  const last = useQuery((d) => d.getMeta('last_backup_at'));
  const [changing, setChanging] = useState(false);
  const [bioKey, setBioKey] = useState(0);

  async function backup() {
    let bytes: Uint8Array;
    try {
      bytes = await session.backupBlob();
    } catch (e) {
      return toast(e instanceof Error ? e.message : 'Backup non riuscito. Riprova.');
    }
    downloadBytes(bytes, `quadra-backup-${todayIso()}.finbak`, 'application/octet-stream', { quiet: true });
    if (!isIOS()) toast(isNative() ? 'Backup salvato nel telefono, in Download/Quadra. Copiane ogni tanto uno sul PC o su Google Drive.' : 'Backup scaricato. Copialo sul PC o su Google Drive.');
  }

  return (
    <section className="page">
      <Back onClick={back} title="Backup e sicurezza" />
      <DriveCard />
      <RecoveryCard />
      <div className="card">
        <h2>Backup cifrato</h2>
        {isNative() && (
          <p className="ok-note">
            <strong>Copia nel backup del telefono attiva.</strong> Ogni modifica viene copiata, cifrata con la tua password, nel backup di Android (Impostazioni › Google › Backup, se attivo). Se reinstalli l&rsquo;app, Quadra la ritrova e ti chiede la password.
          </p>
        )}
        {isIOS() ? (
          <p>Su iPhone non c&rsquo;è la copia automatica nel backup del telefono: ogni tanto salva qui il backup in <strong>File › iCloud Drive</strong> (cifrato con la tua password). Se cambi o ripristini l&rsquo;iPhone, lo riapri da &laquo;Ripristina da un backup&raquo;.</p>
        ) : (
          <p>{isNative() ? 'Per una copia in più, fuori da Google, scarica il file di backup.' : `Scarica una copia completa dei tuoi dati, cifrata con ${session.hasBackupPassword() ? 'la password dei backup' : 'la tua password'}.`} Tienila fuori dal telefono (PC, chiavetta, Google Drive): se perdi il telefono, la ripristini da qui.</p>
        )}
        <p className="small muted">Ultimo backup: {last ? new Date(last).toLocaleString('it-IT') : 'mai'}</p>
        <button className="btn primary" onClick={() => void backup()}>{isIOS() ? 'Salva backup' : 'Scarica backup'}</button>
      </div>
      <BackupPasswordCard />
      <ExportCard onReport={onReport} />
      <div className="card">
        <h2>Sicurezza</h2>
        {!isNative() && (<p className="small">
          Archiviazione protetta dal browser: {session.persisted ? 'attiva' : isIOS() && isStandalone() ? 'decide iOS (aperta dalla Home i dati non scadono, ma tieni un backup in iCloud Drive)' : 'non concessa (installa l’app sulla schermata Home per ottenerla)'}.
        </p>)}
        <div className="actions left">
          <button className="btn" onClick={() => setChanging(true)}>Cambia password</button>
          <button className="btn" onClick={lock}>Blocca ora</button>
        </div>
      </div>
      <BiometricCard key={bioKey} />
      {notificationsSupported() && <NotificationsCard />}
      {isIOS() && <IosRemindersCard />}
      {changing && <ChangePin onClose={() => { setChanging(false); setBioKey((k) => k + 1); }} />}
    </section>
  );
}

function NotificationsCard() {
  const { db, toast } = useApp();
  const wanted = useQuery((d) => notificationsWanted(d));
  const daily = useQuery((d) => dailyReminderWanted(d));
  const [perm, setPerm] = useState<string | null>(null);
  useEffect(() => {
    void notificationPermission().then(setPerm);
    // tornando dalle impostazioni di Android si rilegge il permesso
    const onVis = () => document.visibilityState === 'visible' && void notificationPermission().then(setPerm);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [wanted]);

  async function toggle(on: boolean) {
    try {
      if (on && perm !== 'granted') {
        const ok = await askNotificationPermission();
        setPerm(ok ? 'granted' : 'denied');
        if (!ok) {
          toast('Notifiche bloccate da Android: ti apro le impostazioni di Quadra.');
          return void openNotificationSettings();
        }
      }
      setNotificationsWanted(db, on);
      const n = await syncNotifications(db);
      toast(on ? (n ? `Notifiche attive: ${n} in programma.` : 'Notifiche attive. Nei prossimi 60 giorni non ci sono scadenze: arriveranno quando ne aggiungi.') : 'Notifiche disattivate.');
    } catch (e) {
      toast(`Notifiche non attivate: ${(e as Error)?.message ?? e}`);
    }
  }

  async function test() {
    try {
      if (await testNotification()) {
        setPerm('granted');
        toast('Notifica di prova inviata: guarda in alto sul telefono.');
      } else {
        setPerm('denied');
        toast('Notifiche bloccate da Android: ti apro le impostazioni di Quadra.');
        void openNotificationSettings();
      }
    } catch (e) {
      toast(`Notifica non inviata: ${(e as Error)?.message ?? e}`);
    }
  }

  async function toggleDaily(on: boolean) {
    setDailyReminderWanted(db, on);
    await syncNotifications(db);
    toast(on ? 'Promemoria spese attivo: alle 14 e alle 22, solo se non hai già segnato qualcosa.' : 'Promemoria spese spento.');
  }

  const active = wanted && perm === 'granted';
  return (
    <>
    <div className="card">
      <h2>Notifiche delle scadenze</h2>
      <p className="small">Scadenze, rate, F24 e IMU: un avviso 3 giorni prima alle 9 e uno la mattina stessa. Le programma il telefono, senza internet; il testo non mostra importi.</p>
      <p className="small">Stato: <strong>{active ? 'attive' : perm === 'denied' && wanted ? 'bloccate da Android' : 'spente'}</strong></p>
      {wanted && perm === 'denied' && <p className="warn">Android le sta bloccando: consentile nelle impostazioni di Quadra.</p>}
      <div className="actions left">
        {wanted && perm === 'denied' ? (
          <button className="btn primary" onClick={() => void openNotificationSettings()}>Apri le impostazioni</button>
        ) : (
          <button className="btn" onClick={() => void toggle(!active)}>{active ? 'Disattiva' : 'Attiva'}</button>
        )}
        <button className="btn" onClick={() => void test()}>Manda una prova</button>
      </div>
    </div>
    <div className="card">
      <h2>Promemoria delle spese</h2>
      <p className="small">Alle 14 e alle 22 un messaggio gentile: «Ciao! Hai fatto qualche spesa oggi? Segnala su Quadra». Se hai già segnato qualcosa in quella fascia, quel giorno non arriva. Toccandolo si apre il nuovo movimento.</p>
      <p className="small">Stato: <strong>{daily && active ? 'attivo' : daily ? 'attivo, ma servono le notifiche accese qui sopra' : 'spento'}</strong></p>
      <div className="actions left">
        <button className="btn" onClick={() => void toggleDaily(!daily)}>{daily ? 'Spegni' : 'Accendi'}</button>
      </div>
    </div>
    </>
  );
}

/** iPhone: senza server non si possono programmare notifiche. L'equivalente: le scadenze nel Calendario, con i loro avvisi. */
function IosRemindersCard() {
  const { db } = useApp();
  return (
    <div className="card">
      <h2>Avvisi delle scadenze</h2>
      <p className="small">Su iPhone gli avvisi li dà il Calendario: aggiungi le scadenze (rate, F24, IMU) e ognuna avrà il suo promemoria, anche ad app chiusa e senza internet. Rifallo quando aggiungi scadenze nuove. Il testo non mostra importi.</p>
      <button className="btn" onClick={() => openOrDownload(calendarIcs(db), 'quadra-scadenze.ics', 'text/calendar;charset=utf-8', 'Apri con Calendario')}>Aggiungi al Calendario</button>
      <h3>Promemoria delle spese</h3>
      <p className="small">Su iPhone Quadra non può mandare notifiche da sola: aggiungi al Calendario due avvisi ogni giorno, alle 14 e alle 22, con «Hai fatto qualche spesa oggi? Segnala su Quadra». Li togli quando vuoi eliminando l'evento dal Calendario.</p>
      <button className="btn" onClick={() => openOrDownload(dailyReminderIcs(todayIso(), `${window.location.origin}${window.location.pathname}?nuovo`), 'quadra-promemoria-spese.ics', 'text/calendar;charset=utf-8', 'Apri con Calendario')}>Aggiungi i promemoria</button>
    </div>
  );
}

function BiometricCard() {
  const { toast } = useApp();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void biometricAvailable().then(setAvailable);
    void biometricEnabled().then(setEnabled);
  }, []);

  async function enable() {
    setError(null);
    if (!(await verifyPin(pin))) return setError('Password non corretta.');
    setBusy(true);
    try {
      await enableBiometric(pin);
      setEnabled(true);
      setAsking(false);
      toast(`Sblocco ${bioWith()} attivo.`);
    } catch (e) {
      if (e instanceof BiometricUnsupportedError) setError(isNative() ? `Non disponibile: ${e.message}` : isIOS() ? `Non disponibile su questo iPhone: ${e.message} Serve iOS 18 o successivo, con Face ID (o Touch ID) e il Portachiavi iCloud attivi.` : `Non disponibile su questo telefono: ${e.message} Serve Android 9+ con Chrome aggiornato e Gestore password di Google.`);
      else if (e instanceof BiometricCancelledError) setError('Registrazione annullata.');
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setPin('');
    }
  }

  return (
    <div className="card">
      <h2>Sblocco {bioWith()}</h2>
      {available === false ? (
        <div className="help-inline"><Help>{isIOS() ? 'Su iPhone lo sblocco con Face ID o Touch ID richiede iOS 18 o successivo. Fino ad allora si entra con la password.' : 'Questo dispositivo o browser non offre un sensore di impronta o volto utilizzabile.'}</Help></div>
      ) : enabled ? (
        <>
          <p className="small">Attivo: all&rsquo;apertura puoi usare {bioThe()} al posto della password. La password resta valida e serve per i backup.</p>
          <button className="btn" onClick={() => void disableBiometric().then(() => { setEnabled(false); toast(`Sblocco ${bioWith()} disattivato.`); })}>Disattiva</button>
        </>
      ) : (
        <>
          {isIOS() ? (
            <p className="small">Apri l&rsquo;app con Face ID (o Touch ID) invece della password. La password viene cifrata con una chiave che l&rsquo;iPhone rilascia solo dopo Face ID, tramite una passkey &laquo;Quadra&raquo; nel Portachiavi iCloud: senza, resta illeggibile. La password resta valida.</p>
          ) : <p className="small">Apri l&rsquo;app con l&rsquo;impronta invece della password. La password viene cifrata con una chiave che il telefono usa solo dopo l&rsquo;impronta: senza, resta illeggibile. Se aggiungi una nuova impronta nelle impostazioni, Quadra ti chiederà di nuovo la password.</p>}
          <button className="btn" onClick={() => setAsking(true)}>Attiva</button>
        </>
      )}
      {asking && (
        <Sheet title={isIOS() ? 'Attiva Face ID' : 'Attiva l’impronta'} onClose={() => setAsking(false)}>
          <Field label="Conferma la password"><input type="password" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} /></Field>
          {error && <p className="error">{error}</p>}
          <div className="actions"><button className="btn primary" disabled={busy} onClick={() => void enable()}>{busy ? (isIOS() ? 'Guarda l’iPhone…' : 'Appoggia il dito…') : 'Continua'}</button></div>
        </Sheet>
      )}
    </div>
  );
}

/**
 * Password dei backup: un PIN di 6 cifre ha un milione di combinazioni e chi trova il file può provarle
 * tutte con un computer. Con una password lunga il file di backup resta al sicuro anche fuori dal telefono.
 */
function BackupPasswordCard() {
  const { session, toast } = useApp();
  const [on, setOn] = useState(() => session.hasBackupPassword());
  const [editing, setEditing] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  if (session.ephemeral) return null;
  function save() {
    const problem = backupPasswordProblem(pw);
    if (problem) return setError(problem);
    if (pw !== pw2) return setError('Le due password non coincidono.');
    try {
      session.setBackupPassword(pw);
    } catch (e) {
      return setError(e instanceof Error ? e.message : String(e));
    }
    setOn(true);
    setEditing(false);
    setPw('');
    setPw2('');
    toast('Password dei backup impostata: i prossimi backup si aprono solo con questa.');
  }
  function remove() {
    if (!window.confirm('Togliere la password? I prossimi backup saranno protetti dalla password del profilo.')) return;
    session.setBackupPassword(null);
    setOn(false);
    toast('Password tolta: i prossimi backup si aprono con la password del profilo.');
  }
  return (
    <div className="card">
      <h2>Password dei backup<Help text="Se entri ancora con un PIN corto: un file di backup può finire ovunque (email, chiavetta) e chi lo trova può provare tutti i PIN da 6 cifre con un computer. Con una password lunga non ci riesce." /></h2>
      {on ? (
        <p className="ok-note small"><strong>Attiva.</strong> I file di backup scaricati da qui o dal tasto in alto si aprono solo con la password dei backup. I backup fatti prima si aprono ancora con la password (o il PIN) di allora.</p>
      ) : (
        <p className="small">Utile se entri ancora con un PIN corto: ora i file di backup sono protetti dalla password del profilo. Scegli una password di almeno 10 caratteri, per esempio tre parole a caso.</p>
      )}
      {isNative() && <p className="small muted">La copia nel backup del telefono resta protetta dalla password del profilo.</p>}
      <div className="actions left">
        <button className="btn" onClick={() => { setEditing(true); setError(null); }}>{on ? 'Cambia password' : 'Imposta una password'}</button>
        {on && <button className="btn" onClick={remove}>Togli</button>}
      </div>
      {editing && (
        <Sheet title="Password dei backup" onClose={() => setEditing(false)}>
          <p className="warn small">Scrivila su carta o in un gestore di password: senza questa password i nuovi backup non si aprono, nemmeno con la password del profilo o il codice di recupero.</p>
          <Field label="Password"><input type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></Field>
          <Field label="Ripeti la password"><input type={show ? 'text' : 'password'} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
          <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Mostra</label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions"><button className="btn primary" onClick={save}>Salva</button></div>
        </Sheet>
      )}
    </div>
  );
}

function ChangePin({ onClose }: { onClose: () => void }) {
  const { session, toast } = useApp();
  const [oldPin, setOldPin] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [show, setShow] = useState(false);
  const [savePw, setSavePw] = useState(true);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    if (!(await verifyPin(oldPin))) return setError('La password attuale non è corretta.');
    const problem = passwordProblem(pin);
    if (problem) return setError(problem);
    if (pin !== pin2) return setError('Le due password non coincidono.');
    try {
      await session.changePin(pin);
    } catch (e) {
      return setError(`Password non cambiata: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (savePw && passwordManagerAvailable()) await savePassword(currentUser(session), pin);
    toast(`Password cambiata. I backup vecchi si aprono ancora con quella vecchia. Se usavi ${isIOS() ? 'Face ID, riattivalo' : 'l’impronta, riattivala'}.`);
    onClose();
  }
  const type = show ? 'text' : 'password';
  return (
    <Sheet title="Cambia password" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <input type="text" name="username" autoComplete="username" value={currentUser(session)} readOnly hidden />
        <Field label="Password attuale (o PIN)"><input type={type} autoComplete="current-password" value={oldPin} onChange={(e) => setOldPin(e.target.value)} /></Field>
        <Field label="Nuova password"><input type={type} autoComplete="new-password" autoCapitalize="none" value={pin} onChange={(e) => setPin(e.target.value)} /></Field>
        <button type="button" className="link small pw-suggest" onClick={() => { const p = suggestPassword(); setPin(p); setPin2(p); setShow(true); }}><KeyRound size={14} strokeWidth={1.8} /> Suggerisci una password efficace</button>
        <Field label="Ripeti la nuova password"><input type={type} autoComplete="new-password" autoCapitalize="none" value={pin2} onChange={(e) => setPin2(e.target.value)} /></Field>
        <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Mostra</label>
        {passwordManagerAvailable() && <label className="check"><input type="checkbox" checked={savePw} onChange={(e) => setSavePw(e.target.checked)} /> Salvala nel gestore password</label>}
        {error && <p className="error">{error}</p>}
        <div className="actions"><button className="btn primary" type="submit">Salva</button></div>
      </form>
    </Sheet>
  );
}

/** Google Drive: accesso con Google (nessuna registrazione) e backup automatico nello spazio nascosto dell'app. */
function DriveCard() {
  const { session, toast } = useApp();
  const [drive, setDrive] = useState(() => currentDrive());
  const [st, setSt] = useState<DriveStatus | null>(() => drive?.status() ?? null);
  const [busy, setBusy] = useState(false);
  useEffect(() => onDriveChange(setDrive), []);
  useEffect(() => preloadGoogle(), []);
  useEffect(() => {
    if (!drive) return setSt(null);
    setSt(drive.status());
    return drive.onStatus(setSt);
  }, [drive]);
  if (session.ephemeral || !googleAvailable() || !drive || !st) return null;

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    try {
      await fn();
      if (ok) toast(ok);
    } catch (e) {
      if (!(e instanceof AccountCancelledError)) toast(`Google Drive: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }
  const when = st.last ? new Date(st.last).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : null;
  return (
    <div className="card">
      <h2><Cloud size={18} strokeWidth={1.7} style={{ verticalAlign: '-3px' }} /> Google Drive<Help text="Accedi con Google, senza registrarti a Quadra. Il backup va in uno spazio nascosto del tuo Drive che vede solo Quadra, già cifrato sul telefono: Google non può leggerlo. Su Drive restano l'ultimo salvataggio e una copia al giorno per 7 giorni. Su un telefono nuovo: Ripristina da un backup › Cerca i backup su Google Drive." /></h2>
      {st.state === 'off' ? (
        <>
          <p className="small">Collega il tuo account Google: i backup si salvano da soli su Drive e su un telefono nuovo li ritrovi con un tocco.</p>
          <button className="btn primary" disabled={busy} onClick={() => void run(() => drive.link(), 'Google Drive collegato: backup salvato.')}>{busy ? 'Attendi…' : 'Accedi con Google'}</button>
        </>
      ) : (
        <>
          <p className="small">Collegato a <strong>{st.email}</strong>.</p>
          <p className="small muted">
            {st.state === 'saving' ? 'Salvataggio su Drive in corso…' : when ? `Ultimo salvataggio su Drive: ${when}.` : 'Nessun salvataggio su Drive ancora.'}
            {st.auto ? ' Si aggiorna da solo dopo ogni modifica.' : ' Salvataggio automatico spento.'}
          </p>
          {(st.state === 'error' || st.state === 'consent') && st.message && <p className="warn small">{st.message}</p>}
          <label className="check"><input type="checkbox" checked={st.auto} onChange={(e) => void drive.setAuto(e.target.checked)} /> Salva su Drive in automatico</label>
          <div className="actions left">
            <button className="btn" disabled={busy || st.state === 'saving'} onClick={() => void run(() => drive.saveNow(true), 'Backup salvato su Google Drive.')}>{st.state === 'consent' ? 'Ricollega' : 'Salva ora'}</button>
            <button className="btn ghost" disabled={busy} onClick={() => { if (window.confirm('Scollegare Google? I backup già su Drive restano; Quadra smette di aggiornarli.')) void run(() => drive.unlink(), 'Google scollegato.'); }}>Scollega</button>
          </div>
        </>
      )}
    </div>
  );
}

function OwnerName() {
  const { db, toast } = useApp();
  const saved = useQuery((d) => d.getMeta('owner_name') ?? '');
  const [name, setName] = useState<string | null>(null);
  const value = name ?? saved;
  return (
    <div className="card">
      <Field label="Il tuo nome e cognome" hint="Serve a riconoscere i giroconti verso te stesso (es. Revolut “To Mario Rossi”, “Pagamento da ROSSI MARIO”). Resta solo su questo telefono.">
        <input value={value} onChange={(e) => setName(e.target.value)} placeholder="Nome Cognome" autoComplete="name" />
      </Field>
      <button
        className="btn small"
        onClick={() => {
          db.setMeta('owner_name', value.trim());
          setName(null);
          toast(`Salvato. ${repo.categorizeUncategorized(db)} movimenti sistemati.`);
        }}
      >
        Salva nome
      </button>
    </div>
  );
}

/** Codice di recupero del PIN: si mostra con un tocco, si copia, si conferma di averlo salvato. */
export function RecoveryCard() {
  const { session, db, toast } = useApp();
  const [show, setShow] = useState(false);
  const ack = useQuery((d) => d.getMeta('recovery_ack'));
  if (session.ephemeral) return null;
  const code = show ? session.recoveryCode() : null;
  return (
    <div className={`card ${ack ? '' : 'attention'}`}>
      <h2>Codice di recupero<Help text="Se dimentichi la password, con questo codice ne scegli una nuova senza perdere i dati. Scrivilo su carta o salvalo in un gestore di password, non in una foto sul telefono. È dentro anche ai tuoi backup." /></h2>
      {code ? (
        <>
          <p className="recovery-code" aria-label="Codice di recupero">{code}</p>
          <div className="actions">
            <button className="btn" onClick={() => { void navigator.clipboard?.writeText(code).then(() => toast('Codice copiato.')).catch(() => undefined); }}>Copia</button>
            {!ack && <button className="btn primary" onClick={() => { db.setMeta('recovery_ack', new Date().toISOString()); setShow(false); toast('Bene: tienilo al sicuro.'); }}>L&rsquo;ho salvato</button>}
            {ack && <button className="btn" onClick={() => setShow(false)}>Nascondi</button>}
          </div>
        </>
      ) : (
        <button className="btn primary" onClick={() => setShow(true)}>{ack ? 'Mostra il codice' : 'Mostra e salva il codice'}</button>
      )}
    </div>
  );
}

/** Vibrazioni brevi (scelta, salvato, avviso): solo nell'app Android, si possono spegnere. */
function HapticsToggle() {
  const [on, setOn] = useState(hapticsOn);
  return <Toggle label="Vibrazioni al tocco" sub="Brevi, quando cambi una scelta, salvi o elimini" checked={on} onChange={(v) => { setHapticsOn(v); setOn(v); if (v) hapticSelect(); }} />;
}
