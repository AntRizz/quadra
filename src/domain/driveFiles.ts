// Quali file tenere nello spazio nascosto di Quadra su Google Drive (appDataFolder).
// Per ogni archivio (qid, un codice casuale che sta dentro l'archivio e viaggia con i backup):
//  - una copia "corrente", sovrascritta a ogni salvataggio;
//  - una copia al giorno, tenute le ultime DAILY_KEEP: se si salva per errore qualcosa di sbagliato,
//    si torna al giorno prima.

export const DAILY_KEEP = 7;

export interface DriveFile {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
  appProperties?: Record<string, string>;
}

export interface DrivePlan {
  /** file corrente da aggiornare (null: da creare) */
  currentId: string | null;
  /** manca la copia di oggi: va creata */
  needDaily: boolean;
  /** copie giornaliere vecchie da cancellare (tenendo conto di quella di oggi, se va creata) */
  deleteIds: string[];
}

export const isQuadraFile = (f: DriveFile) => f.appProperties?.quadra === '1';

export function planDriveSave(files: DriveFile[], qid: string, today: string): DrivePlan {
  const mine = files.filter((f) => isQuadraFile(f) && f.appProperties?.qid === qid);
  const current = mine
    .filter((f) => f.appProperties?.kind === 'current')
    .sort((a, b) => String(b.modifiedTime ?? '').localeCompare(String(a.modifiedTime ?? '')));
  const daily = mine
    .filter((f) => f.appProperties?.kind === 'daily')
    .sort((a, b) => String(b.appProperties?.day ?? '').localeCompare(String(a.appProperties?.day ?? '')));
  const needDaily = !daily.some((f) => f.appProperties?.day === today);
  const keep = needDaily ? DAILY_KEEP - 1 : DAILY_KEEP;
  return {
    currentId: current[0]?.id ?? null,
    needDaily,
    // eventuali doppioni della copia corrente (due telefoni nello stesso istante) e giornaliere oltre il limite
    deleteIds: [...current.slice(1), ...daily.slice(keep)].map((f) => f.id),
  };
}

export interface DriveBackupChoice {
  id: string;
  profile: string;
  kind: 'current' | 'daily';
  day: string | null;
  modifiedTime: string | null;
  size: number | null;
}

/** Backup da proporre al ripristino: prima le copie correnti (più recenti in alto), poi quelle dei giorni prima. */
export function restoreChoices(files: DriveFile[]): DriveBackupChoice[] {
  return files
    .filter(isQuadraFile)
    .map((f) => ({
      id: f.id,
      profile: f.appProperties?.profile || 'Profilo',
      kind: (f.appProperties?.kind === 'daily' ? 'daily' : 'current') as 'current' | 'daily',
      day: f.appProperties?.day ?? null,
      modifiedTime: f.modifiedTime ?? null,
      size: f.size ? Number(f.size) : null,
    }))
    .sort((a, b) => (a.kind === b.kind ? String(b.modifiedTime ?? '').localeCompare(String(a.modifiedTime ?? '')) : a.kind === 'current' ? -1 : 1));
}
