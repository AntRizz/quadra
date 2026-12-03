// PDF dei dati: prima pagina con il riepilogo, poi una tabella per sezione (movimenti, conti, finanziamenti...).
// Si crea nel telefono con jsPDF (caricato solo quando serve), senza internet.
import type { Sheet } from './exportData';
import { periodTotals } from './exportData';
import { formatCents } from './money';
import { formatDate } from './dates';

/** Il PDF usa i caratteri standard (Helvetica): i simboli fuori dalla tabella Windows-1252 si sostituiscono. */
function pdfText(s: string): string {
  return s
    .replace(/[  ]/g, ' ')
    .replace(/[›»]/g, '>')
    .replace(/[‹«]/g, '<')
    .replace(/[•·]/g, '-')
    .replace(/[−]/g, '-')
    .replace(/[^\x20-\x7e -ÿ€’‘“”–—…]/g, '');
}

function cellText(v: string | number | null, kind: string): string {
  if (v == null || v === '') return '';
  if (kind === 'eur' && typeof v === 'number') return formatCents(v);
  if (kind === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDate(v);
  if (typeof v === 'number') return v.toLocaleString('it-IT');
  return v;
}

export async function sheetsToPdf(sheets: Sheet[], opts: { title: string; period: string; profile?: string; today: string }): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: opts.title, creator: 'Quadra' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  const ink: [number, number, number] = [40, 36, 32];
  const accent: [number, number, number] = [193, 95, 60];
  const muted: [number, number, number] = [120, 112, 104];
  let page = 1;

  const footer = () => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...muted);
    doc.text(pdfText(`Quadra · ${opts.title} · creato il ${formatDate(opts.today)}`), M, H - 6);
    doc.text(`Pagina ${page}`, W - M, H - 6, { align: 'right' });
  };

  // ---- prima pagina: riepilogo ----
  doc.setTextColor(...accent);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('Quadra', M, 22);
  doc.setTextColor(...ink);
  doc.setFontSize(15);
  doc.text(pdfText(opts.title), M, 32);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...muted);
  doc.text(pdfText(`${opts.period}${opts.profile ? ` · ${opts.profile}` : ''}`), M, 39);

  const mov = sheets.find((s) => s.name === 'Movimenti');
  const conti = sheets.find((s) => s.name === 'Conti');
  let y = 52;
  const kpi = (label: string, value: string, x: number) => {
    doc.setFontSize(9);
    doc.setTextColor(...muted);
    doc.text(pdfText(label), x, y);
    doc.setFontSize(14);
    doc.setTextColor(...ink);
    doc.setFont('helvetica', 'bold');
    doc.text(pdfText(value), x, y + 7);
    doc.setFont('helvetica', 'normal');
  };
  if (mov) {
    const t = periodTotals(mov);
    kpi('Entrate del periodo', formatCents(t.income), M);
    kpi('Uscite del periodo', formatCents(t.expense), M + 70);
    kpi('Differenza', formatCents(t.income + t.expense), M + 140);
    kpi('Movimenti', String(t.count), M + 210);
    y += 18;
  }
  if (conti) {
    const live = conti.rows.filter((r) => r[5] !== 'sì' && r[3] === 'EUR');
    const total = live.reduce((s, r) => s + (Number(r[4]) || 0), 0);
    kpi('Saldo dei conti (in euro, oggi)', formatCents(total), M);
    y += 18;
  }
  doc.setFontSize(8.5);
  doc.setTextColor(...muted);
  doc.text(pdfText('Giroconti tra i tuoi conti esclusi da entrate e uscite. Questo file non è cifrato: conservalo con cura.'), M, y);
  footer();

  // ---- tabelle ----
  for (const s of sheets) {
    if (!s.rows.length) continue;
    doc.addPage();
    page++;
    y = M + 6;
    const totalW = s.columns.reduce((t, c) => t + (c.width ?? 12), 0);
    const widths = s.columns.map((c) => ((c.width ?? 12) / totalW) * (W - 2 * M));
    const rowH = 5.2;
    const header = () => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...accent);
      doc.text(pdfText(s.name), M, y);
      y += 6;
      doc.setFontSize(8);
      doc.setTextColor(...ink);
      let x = M;
      s.columns.forEach((c, i) => {
        const right = c.kind === 'eur' || c.kind === 'num';
        doc.text(pdfText(c.title), right ? x + widths[i] - 1 : x + 2.5, y, right ? { align: 'right' } : undefined);
        x += widths[i];
      });
      y += 1.5;
      doc.setDrawColor(...accent);
      doc.line(M, y, W - M, y);
      y += rowH - 1;
      doc.setFont('helvetica', 'normal');
    };
    header();
    s.rows.forEach((r, ri) => {
      if (y > H - 14) {
        footer();
        doc.addPage();
        page++;
        y = M + 6;
        header();
      }
      if (ri % 2 === 1) {
        doc.setFillColor(246, 242, 236);
        doc.rect(M, y - rowH + 1.4, W - 2 * M, rowH, 'F');
      }
      let x = M;
      s.columns.forEach((c, i) => {
        const raw = pdfText(cellText(r[i], c.kind));
        const right = c.kind === 'eur' || c.kind === 'num';
        let txt = raw;
        if (doc.getTextWidth(txt) > widths[i] - 2) {
          while (txt.length > 1 && doc.getTextWidth(`${txt}…`) > widths[i] - 2) txt = txt.slice(0, -1);
          txt = `${txt}…`;
        }
        if (c.kind === 'eur' && typeof r[i] === 'number' && (r[i] as number) < 0) doc.setTextColor(160, 50, 40);
        else doc.setTextColor(...ink);
        doc.text(txt, right ? x + widths[i] - 1 : x + 2.5, y, right ? { align: 'right' } : undefined);
        x += widths[i];
      });
      y += rowH;
    });
    footer();
  }
  return new Uint8Array(doc.output('arraybuffer'));
}
