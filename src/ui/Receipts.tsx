import { Ic } from './icons';
import { Camera } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp, useQuery } from './common';
import * as att from '../domain/attachments';
import type { Db } from '../db/database';

/** Riduce la foto (lato lungo max 1600 px, JPEG ~75%): uno scontrino resta leggibile e pesa 100-300 KB. */
export async function compressImage(file: File, maxSide = 1600, quality = 0.75): Promise<Uint8Array> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Foto non leggibile'))), 'image/jpeg', quality));
  return new Uint8Array(await blob.arrayBuffer());
}

export function saveReceipt(db: Db, txId: number, bytes: Uint8Array) {
  att.addAttachment(db, txId, 'image/jpeg', bytes);
}

function useBlobUrl(bytes: Uint8Array | null, mime = 'image/jpeg'): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!bytes) return setUrl(null);
    const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [bytes, mime]);
  return url;
}

function Thumb({ bytes, onOpen, label }: { bytes: Uint8Array; onOpen: () => void; label: string }) {
  const url = useBlobUrl(bytes);
  return (
    <button className="receipt-thumb" onClick={onOpen} aria-label={label}>
      {url && <img src={url} alt="" />}
    </button>
  );
}

function Viewer({ bytes, onClose, onDelete }: { bytes: Uint8Array; onClose: () => void; onDelete: () => void }) {
  const url = useBlobUrl(bytes);
  return createPortal(
    <div className="receipt-viewer" role="dialog" aria-modal="true" aria-label="Scontrino" onClick={onClose}>
      {url && <img src={url} alt="Foto dello scontrino" onClick={(e) => e.stopPropagation()} />}
      <div className="receipt-actions" onClick={(e) => e.stopPropagation()}>
        <button className="btn danger" onClick={onDelete}>Elimina foto</button>
        <button className="btn primary" onClick={onClose}>Chiudi</button>
      </div>
    </div>,
    document.body,
  );
}

function AddPhoto({ onAdd }: { onAdd: (bytes: Uint8Array) => void }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  return (
    <label className={`receipt-add ${busy ? 'busy' : ''}`}>
      <input
        type="file"
        accept="image/*"
        aria-label="Aggiungi la foto dello scontrino"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setBusy(true);
          try {
            onAdd(await compressImage(f));
          } catch {
            toast('Non riesco a leggere questa immagine.');
          } finally {
            setBusy(false);
          }
        }}
      />
      <span aria-hidden="true">{busy ? '…' : <Ic i={Camera} />}</span>
      <span className="small">{busy ? 'Riduco…' : 'Foto'}</span>
    </label>
  );
}

/** Scontrini di un movimento già salvato. */
export function Receipts({ txId }: { txId: number }) {
  const { db } = useApp();
  const list = useQuery((d) => att.listAttachments(d, txId).map((a) => ({ ...a, data: att.getAttachment(d, a.id)!.data })), [txId]);
  const [open, setOpen] = useState<number | null>(null);
  const cur = list.find((a) => a.id === open);
  return (
    <div className="receipts">
      <span className="field-label">Scontrino o ricevuta</span>
      <div className="receipt-row">
        {list.map((a, i) => <Thumb key={a.id} bytes={a.data} onOpen={() => setOpen(a.id)} label={`Apri la foto ${i + 1}`} />)}
        <AddPhoto onAdd={(b) => saveReceipt(db, txId, b)} />
      </div>
      {cur && <Viewer bytes={cur.data} onClose={() => setOpen(null)} onDelete={() => { if (window.confirm('Eliminare la foto?')) { att.deleteAttachment(db, cur.id); setOpen(null); } }} />}
    </div>
  );
}

/** Per un movimento nuovo: le foto restano in attesa e si salvano con il movimento. */
export function PendingReceipts({ items, onChange }: { items: Uint8Array[]; onChange: (v: Uint8Array[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="receipts">
      <span className="field-label">Scontrino o ricevuta</span>
      <div className="receipt-row">
        {items.map((b, i) => <Thumb key={i} bytes={b} onOpen={() => setOpen(i)} label={`Apri la foto ${i + 1}`} />)}
        <AddPhoto onAdd={(b) => onChange([...items, b])} />
      </div>
      {open != null && items[open] && <Viewer bytes={items[open]} onClose={() => setOpen(null)} onDelete={() => { onChange(items.filter((_, k) => k !== open)); setOpen(null); }} />}
    </div>
  );
}
