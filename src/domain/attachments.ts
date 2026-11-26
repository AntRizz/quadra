// Foto degli scontrini: salvate nel database cifrato insieme ai movimenti (finiscono anche nel backup).
import type { Db } from '../db/database';

export interface AttachmentInfo {
  id: number;
  tx_id: number;
  mime: string;
  size: number;
  created_at: string;
}

export function listAttachments(db: Db, txId: number): AttachmentInfo[] {
  return db.all<AttachmentInfo>('SELECT id, tx_id, mime, length(data) AS size, created_at FROM attachments WHERE tx_id = ? ORDER BY id', [txId]);
}

export function getAttachment(db: Db, id: number): { mime: string; data: Uint8Array } | null {
  return db.get<{ mime: string; data: Uint8Array }>('SELECT mime, data FROM attachments WHERE id = ?', [id]) ?? null;
}

export function addAttachment(db: Db, txId: number, mime: string, data: Uint8Array): number {
  return db.run('INSERT INTO attachments (tx_id, mime, data) VALUES (?, ?, ?)', [txId, mime, data]);
}

export function deleteAttachment(db: Db, id: number) {
  db.run('DELETE FROM attachments WHERE id = ?', [id]);
}

export function attachmentsSize(db: Db): { count: number; bytes: number } {
  return db.get<{ count: number; bytes: number }>('SELECT COUNT(*) AS count, COALESCE(SUM(length(data)), 0) AS bytes FROM attachments') ?? { count: 0, bytes: 0 };
}
