import { useEffect, useState } from 'react';
import { ThemePicker } from './theme';
import { BiometricCancelledError, BiometricUnsupportedError, biometricAvailable, biometricEnabled, disableBiometric, enableBiometric } from '../crypto/biometric';
import { AccountSelect, CategorySelect, Empty, Field, Segmented, Sheet, inputToCents, useApp, useQuery, Help } from './common';
import * as repo from '../domain/repo';
import { ExportCard } from './ExportData';
import { startTour } from './Tour';
import { openWhatsNew } from './WhatsNew';
import { backupPasswordProblem, deleteOpenProfile, downloadBytes, openOrDownload, renameProfile, verifyPin } from './session';
import { calendarIcs } from '../domain/planRepo';
import { PROFILE_COLORS, initials, listProfiles } from '../storage/profiles';
import { todayIso } from '../domain/dates';
import type { Direction, MatchType } from '../domain/types';
import { isNative } from '../platform/native';
import { bioName, bioThe, bioWith, isIOS, isStandalone } from '../platform/ios';
import { adsActive, privacyOptions } from '../platform/ads';
import { AdFreeCard } from './NativeShell';
import { feedbackText, openWhatsApp, reportProblem, shareFeedback } from '../platform/support';
import { askNotificationPermission, notificationPermission, notificationsSupported, notificationsWanted, setNotificationsWanted, syncNotifications, testNotification } from '../platform/notify';
import { APP_VERSION } from '../version';
import { CatIcon } from './icons';
import { PeriodReport } from './PeriodReport';
import { Compass, FileBarChart, FileText, Gift, LifeBuoy, MessageCircle, Send, Share2, ShieldCheck, Tags, Trash2, Wand2 } from 'lucide-react';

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
  if (view === 'backup') return <Backup back={() => setView('menu')} />;
  if (view === 'legale') return <Legal back={() => setView('menu')} />;
  if (view === 'feedback') return <Feedback back={() => setView('menu')} />;
  if (view === 'report') return <PeriodReport back={() => setView('menu')} />;
  return (
    <section className="page">
      <h1>Altro</h1>
      <ProfileCard />
      <h3 className="menu-group">Sicurezza e dati</h3>
      <ul className="list card menu">
        <li><button className="row" onClick={() => setView('report')}><span className="menu-ico"><FileBarChart size={18} strokeWidth={1.6} /></span><div><div className="row-title">Report del periodo</div><div className="row-sub">Entrate, spese e totale in PDF o Excel</div></div><span className="chev">›</span></button></li>
        <li><button className="row" onClick={() => setView('backup')}><span className="menu-ico"><ShieldCheck size={18} strokeWidth={1.6} /></span><div><div className="row-title">Backup, PIN e {bioName()}</div><div className="row-sub">Esporta in PDF, Excel, CSV, JSON{notificationsSupported() ? ' · notifiche' : ''}</div></div><span className="chev">›</span></button></li>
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
      <div className="card"><ThemePicker /></div>
      <h3 className="menu-group">Assistenza</h3>
      <ul className="list card menu">
        <li><button className="row" onClick={startTour}><span className="menu-ico"><Compass size={18} strokeWidth={1.6} /></span><div><div className="row-title">Guida introduttiva</div><div className="row-sub">Rivedi dove sono le cose</div></div><span className="chev">›</span></button></li>
        <li><button className="row" onClick={openWhatsNew}><span className="menu-ico"><Gift size={18} strokeWidth={1.6} /></span><div><div className="row-title">Novità della versione</div><div className="row-sub">Cosa è cambiato in Quadra {APP_VERSION}</div></div><span className="chev">›</span></button></li>
        <li><button className="row" onClick={() => setView('feedback')}><span className="menu-ico"><MessageCircle size={18} strokeWidth={1.6} /></span><div><div className="row-title">Manda un feedback</div><div className="row-sub">Idee, problemi, cosa non è chiaro</div></div><span className="chev">›</span></button></li>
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
      if (!(await verifyPin(pin))) return setError('PIN non corretto.');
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
        </div>
        <button className="btn small ghost" onClick={() => { setName(info.name); setColor(info.color); setEdit(true); }}>Modifica</button>
        <button className="btn small" onClick={lock}>Cambia</button>
      </div>
      {edit && (
        <Sheet title="Il tuo profilo" onClose={() => setEdit(false)}>
          <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} /></Field>
          <Field label="Colore" group>
            <div className="color-row">
              {PROFILE_COLORS.map((c) => (
                <button key={c} type="button" className={`color-dot ${c === color ? 'on' : ''}`} style={{ background: c }} aria-label={`Colore ${c}`} aria-pressed={c === color} onClick={() => setColor(c)} />
              ))}
            </div>
          </Field>
          <button className="btn primary wide" onClick={() => void renameProfile(session, { name, color }).then(() => { setEdit(false); toast('Profilo aggiornato.'); })}>Salva</button>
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
            <Field label="PIN di questo profilo, per confermare">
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
        <p className="small">Tutto quello che inserisci resta su questo dispositivo, cifrato con il tuo PIN (AES-GCM 256). L&rsquo;app non invia i tuoi dati a nessun server e non usa statistiche d&rsquo;uso. Unica eccezione: nell&rsquo;app Android gratuita il banner pubblicitario di Google raccoglie dati tecnici del telefono (come l&rsquo;ID pubblicità), mai i tuoi dati finanziari; con l&rsquo;abbonamento sparisce. Nessuno, nemmeno chi ha creato l&rsquo;app, può leggerli o recuperarli: fai backup regolari. Il file di backup è protetto dal PIN oppure, se la imposti in Backup e sicurezza, da una password dei backup più lunga: è la scelta più sicura se il file finisce in mani sbagliate.</p>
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
  function rename(id: number, old: string) {
    const name = window.prompt('Nuovo nome', old);
    if (name?.trim()) repo.renameCategory(db, id, name);
  }
  function remove(id: number, name: string) {
    if (window.confirm(`Eliminare "${name}"? I movimenti resteranno senza categoria.`)) repo.deleteCategory(db, id);
  }
  return (
    <section className="page">
      <Back onClick={back} title="Categorie" />
      <div className="actions left"><button className="btn" onClick={addGroup}>+ Nuovo gruppo</button></div>
      {groups.map((g) => (
        <div key={g.id} className="card">
          <div className="page-head">
            <h2><CatIcon name={g.name} />{g.name} <span className="muted small">{g.kind === 'entrata' ? 'entrate' : 'uscite'}</span></h2>
            <button className="btn small" onClick={() => rename(g.id, g.name)}>Rinomina</button>
          </div>
          <ul className="list">
            {cats.filter((c) => c.parent_id === g.id).map((c) => (
              <li key={c.id} className="row">
                <div>
                  <div className="row-title"><CatIcon name={c.name} group={g.name} size={16} />{c.name}</div>
                  {c.tax_tag && <div className="row-sub">possibile detrazione 730: {c.tax_tag}</div>}
                </div>
                <div className="row-actions">
                  <button className="btn small" onClick={() => rename(c.id, c.name)}>Rinomina</button>
                  <button className="btn small danger" onClick={() => remove(c.id, c.name)}>Elimina</button>
                </div>
              </li>
            ))}
          </ul>
          <button className="btn small" onClick={() => add(g.id, g.kind)}>+ Aggiungi voce</button>
        </div>
      ))}
    </section>
  );
}

function Backup({ back }: { back: () => void }) {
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
      <RecoveryCard />
      <div className="card">
        <h2>Backup cifrato</h2>
        {isNative() && (
          <p className="ok-note">
            <strong>Copia automatica attiva.</strong> Ogni modifica viene copiata, cifrata con il tuo PIN, nel backup del telefono (Impostazioni › Google › Backup, se attivo). Se reinstalli l&rsquo;app o passi a un telefono nuovo, Quadra la ritrova e ti chiede il PIN.
          </p>
        )}
        {isIOS() ? (
          <p>Su iPhone non c&rsquo;è la copia automatica nel backup del telefono: ogni tanto salva qui il backup in <strong>File › iCloud Drive</strong> (cifrato con il tuo PIN). Se cambi o ripristini l&rsquo;iPhone, lo riapri da &laquo;Ripristina da un file di backup&raquo;.</p>
        ) : (
          <p>{isNative() ? 'Per una copia in più, fuori da Google, scarica il file di backup.' : `Scarica una copia completa dei tuoi dati, cifrata con ${session.hasBackupPassword() ? 'la password dei backup' : 'il tuo PIN'}.`} Tienila fuori dal telefono (PC, chiavetta, Google Drive): se perdi il telefono, la ripristini da qui.</p>
        )}
        <p className="small muted">Ultimo backup: {last ? new Date(last).toLocaleString('it-IT') : 'mai'}</p>
        <button className="btn primary" onClick={() => void backup()}>{isIOS() ? 'Salva backup' : 'Scarica backup'}</button>
      </div>
      <BackupPasswordCard />
      <ExportCard />
      <div className="card">
        <h2>Sicurezza</h2>
        <p className="small">
          Archiviazione protetta dal browser: {session.persisted ? 'attiva' : isIOS() && isStandalone() ? 'decide iOS (aperta dalla Home i dati non scadono, ma tieni un backup in iCloud Drive)' : 'non concessa (installa l’app sulla schermata Home per ottenerla)'}.
        </p>
        <div className="actions left">
          <button className="btn" onClick={() => setChanging(true)}>Cambia PIN</button>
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
  const [perm, setPerm] = useState<string | null>(null);
  useEffect(() => {
    void notificationPermission().then(setPerm);
  }, [wanted]);

  async function toggle(on: boolean) {
    try {
      if (on && perm !== 'granted') {
        const ok = await askNotificationPermission();
        setPerm(ok ? 'granted' : 'denied');
        if (!ok) return toast('Notifiche bloccate: consentile da Impostazioni › App › Quadra › Notifiche.');
      }
      setNotificationsWanted(db, on);
      const n = await syncNotifications(db);
      toast(on ? (n ? `Notifiche attive: ${n} in programma nei prossimi 60 giorni.` : 'Notifiche attive. Nei prossimi 60 giorni non ci sono scadenze: arriveranno quando ne aggiungi.') : 'Notifiche disattivate.');
    } catch (e) {
      toast(`Notifiche non attivate: ${(e as Error)?.message ?? e}`);
    }
  }

  async function test() {
    try {
      if (await testNotification()) {
        setPerm('granted');
        toast('Notifica di prova inviata: guarda in alto sul telefono.');
      } else toast('Notifiche bloccate: consentile da Impostazioni › App › Quadra › Notifiche.');
    } catch (e) {
      toast(`Notifica non inviata: ${(e as Error)?.message ?? e}`);
    }
  }

  const active = wanted && perm === 'granted';
  return (
    <div className="card">
      <h2>Notifiche delle scadenze</h2>
      <p className="small">Scadenze, rate, F24 e IMU: un avviso 3 giorni prima alle 9 e uno la mattina stessa. Le programma il telefono, senza internet; il testo non mostra importi.</p>
      <p className="small">Stato: <strong>{active ? 'attive' : perm === 'denied' && wanted ? 'bloccate da Android' : 'spente'}</strong></p>
      {wanted && perm === 'denied' && <p className="warn">Android le sta bloccando: consentile da Impostazioni › App › Quadra › Notifiche.</p>}
      <div className="actions left">
        <button className="btn" onClick={() => void toggle(!active)}>{active ? 'Disattiva' : 'Attiva'}</button>
        <button className="btn" onClick={() => void test()}>Manda una prova</button>
      </div>
    </div>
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
    if (!(await verifyPin(pin))) return setError('PIN non corretto.');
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
        <div className="help-inline"><Help>{isIOS() ? 'Su iPhone lo sblocco con Face ID o Touch ID richiede iOS 18 o successivo. Fino ad allora si entra con il PIN.' : 'Questo dispositivo o browser non offre un sensore di impronta o volto utilizzabile.'}</Help></div>
      ) : enabled ? (
        <>
          <p className="small">Attivo: all&rsquo;apertura puoi usare {bioThe()} al posto del PIN. Il PIN resta valido e serve per i backup.</p>
          <button className="btn" onClick={() => void disableBiometric().then(() => { setEnabled(false); toast(`Sblocco ${bioWith()} disattivato.`); })}>Disattiva</button>
        </>
      ) : (
        <>
          {isIOS() ? (
            <p className="small">Apri l&rsquo;app con Face ID (o Touch ID) invece del PIN. Il PIN viene cifrato con una chiave che l&rsquo;iPhone rilascia solo dopo Face ID, tramite una passkey &laquo;Quadra&raquo; nel Portachiavi iCloud: senza, resta illeggibile. Il PIN resta valido.</p>
          ) : <p className="small">Apri l&rsquo;app con l&rsquo;impronta invece del PIN. Il PIN viene cifrato con una chiave che il telefono usa solo dopo l&rsquo;impronta: senza, resta illeggibile. Se aggiungi una nuova impronta nelle impostazioni, Quadra ti chiederà di nuovo il PIN.</p>}
          <button className="btn" onClick={() => setAsking(true)}>Attiva</button>
        </>
      )}
      {asking && (
        <Sheet title={isIOS() ? 'Attiva Face ID' : 'Attiva l’impronta'} onClose={() => setAsking(false)}>
          <Field label="Conferma il PIN"><input type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} /></Field>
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
    if (!window.confirm('Togliere la password? I prossimi backup saranno protetti solo dal PIN.')) return;
    session.setBackupPassword(null);
    setOn(false);
    toast('Password tolta: i prossimi backup si aprono con il PIN.');
  }
  return (
    <div className="card">
      <h2>Password dei backup<Help text="Il PIN protegge Quadra sul telefono. Un file di backup però può finire ovunque (Drive, email, chiavetta) e chi lo trova può provare tutti i PIN da 6 cifre con un computer. Con una password lunga non ci riesce." /></h2>
      {on ? (
        <p className="ok-note small"><strong>Attiva.</strong> I file di backup scaricati da qui o dal tasto in alto si aprono solo con la password dei backup. I backup fatti prima si aprono ancora con il PIN di allora.</p>
      ) : (
        <p className="small">Consigliata: i file di backup sono protetti solo dal PIN. Scegli una password di almeno 10 caratteri, per esempio tre parole a caso.</p>
      )}
      {isNative() && <p className="small muted">La copia automatica nel backup del telefono resta protetta dal PIN.</p>}
      <div className="actions left">
        <button className="btn" onClick={() => { setEditing(true); setError(null); }}>{on ? 'Cambia password' : 'Imposta una password'}</button>
        {on && <button className="btn" onClick={remove}>Togli</button>}
      </div>
      {editing && (
        <Sheet title="Password dei backup" onClose={() => setEditing(false)}>
          <p className="warn small">Scrivila su carta o in un gestore di password: senza questa password i nuovi backup non si aprono, nemmeno con il PIN o il codice di recupero.</p>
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
  const [error, setError] = useState<string | null>(null);
  async function save() {
    if (!(await verifyPin(oldPin))) return setError('Il PIN attuale non è corretto.');
    if (pin.length < 6) return setError('Il nuovo PIN deve avere almeno 6 caratteri.');
    if (pin !== pin2) return setError('I due PIN non coincidono.');
    try {
      await session.changePin(pin);
    } catch (e) {
      return setError(`PIN non cambiato: ${e instanceof Error ? e.message : String(e)}`);
    }
    toast('PIN cambiato. I backup vecchi si aprono ancora con il PIN vecchio. Se usavi l’impronta, riattivala.'.replace('l’impronta, riattivala', isIOS() ? 'Face ID, riattivalo' : 'l’impronta, riattivala'));
    onClose();
  }
  return (
    <Sheet title="Cambia PIN" onClose={onClose}>
      <Field label="PIN attuale"><input type="password" inputMode="numeric" value={oldPin} onChange={(e) => setOldPin(e.target.value)} /></Field>
      <Field label="Nuovo PIN"><input type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} /></Field>
      <Field label="Ripeti il nuovo PIN"><input type="password" inputMode="numeric" value={pin2} onChange={(e) => setPin2(e.target.value)} /></Field>
      {error && <p className="error">{error}</p>}
      <div className="actions"><button className="btn primary" onClick={() => void save()}>Salva</button></div>
    </Sheet>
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
      <h2>Codice di recupero<Help text="Se dimentichi il PIN, con questo codice ne scegli uno nuovo senza perdere i dati. Scrivilo su carta o salvalo in un gestore di password, non in una foto sul telefono. È dentro anche ai tuoi backup." /></h2>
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
