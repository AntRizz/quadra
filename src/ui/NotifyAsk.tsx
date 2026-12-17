// Richiesta del permesso per le notifiche, spiegata prima che Android mostri la sua finestra.
// Compare una volta sola nell'app Android, dopo la guida iniziale e le novità, se Android non ha ancora deciso.
// Prima (fino alla 1.10) il permesso si chiedeva solo quando c'era già una scadenza: molti non lo vedevano mai.
import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { useApp, useQuery } from './common';
import { APP_VERSION } from '../version';
import { askNotificationPermission, markNotificationAsked, notificationAsked, notificationPermission, notificationsSupported, notificationsWanted, syncNotifications } from '../platform/notify';

export function NotifyAsk() {
  const { db, session, toast } = useApp();
  const ready = useQuery((d) => d.getMeta('tour_done') != null && d.getMeta('seen_version') === APP_VERSION && notificationsWanted(d));
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!notificationsSupported() || session.ephemeral || !ready || notificationAsked()) return;
    let alive = true;
    const t = setTimeout(() => void notificationPermission().then((p) => { if (alive && p === 'prompt') setOpen(true); }).catch(() => undefined), 1200);
    return () => { alive = false; clearTimeout(t); };
  }, [ready, session.ephemeral]);
  if (!open) return null;

  async function yes() {
    setOpen(false);
    const ok = await askNotificationPermission().catch(() => false);
    if (!ok) return toast('Notifiche non attive: puoi attivarle da Altro › Backup e sicurezza.');
    const n = await syncNotifications(db);
    toast(n ? `Notifiche attive: ${n} in programma.` : 'Notifiche attive: ti avviserò quando aggiungi scadenze e rate.');
  }

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Notifiche">
      <div className="sheet notify-ask">
        <BellRing size={28} strokeWidth={1.6} className="notify-ico" aria-hidden="true" />
        <h2>Ti avviso delle scadenze?</h2>
        <p className="small">Rate, bollette, F24 e IMU: un avviso 3 giorni prima e uno la mattina stessa. In più, alle 14 e alle 22, un promemoria per segnare le spese (lo spegni da Altro). Le notifiche le programma il telefono, senza internet, e non mostrano importi.</p>
        <div className="actions">
          <button className="btn ghost" onClick={() => { markNotificationAsked(); setOpen(false); }}>Non ora</button>
          <button className="btn primary" onClick={() => void yes()}>Attiva le notifiche</button>
        </div>
      </div>
    </div>
  );
}
