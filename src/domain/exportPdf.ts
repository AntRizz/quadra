// PDF dei dati: prima pagina con il riepilogo, poi una tabella per sezione (movimenti, conti, finanziamenti...).
// Si crea nel telefono con jsPDF (caricato solo quando serve), senza internet.
import type { Sheet } from './exportData';
import { periodTotals } from './exportData';
import { formatCents } from './money';
import { formatDate } from './dates';
import type { Overview, OverviewSlice } from './overview';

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

export async function sheetsToPdf(sheets: Sheet[], opts: { title: string; period: string; profile?: string; today: string; overview?: Overview }): Promise<Uint8Array> {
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

  // ---- panoramica: cifre di oggi e del periodo, torte e conti ----
  function drawOverview(o: Overview) {
    const colW = (W - 2 * M) / 4;
    const figure = (label: string, value: string, col: number, top: number) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...muted);
      doc.text(pdfText(label), M + col * colW, top);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15);
      doc.setTextColor(...ink);
      doc.text(pdfText(value), M + col * colW, top + 7);
      doc.setFont('helvetica', 'normal');
    };
    figure('Patrimonio netto', formatCents(o.net_worth_cents), 0, 49);
    figure('Liquidità di oggi', formatCents(o.liquidity_cents), 1, 49);
    figure(o.free_cents < 0 ? 'Libera: mancano' : 'Libera', formatCents(o.free_cents), 2, 49);
    figure(`Impegnata fino al ${formatDate(o.committed_until)}`, formatCents(o.committed_cents), 3, 49);
    const net = o.income_cents - o.expense_cents;
    figure('Entrate del periodo', formatCents(o.income_cents), 0, 65);
    figure('Spese del periodo', formatCents(o.expense_cents), 1, 65);
    figure('Totale', `${net > 0 ? '+' : ''}${formatCents(net)}`, 2, 65);
    pie('Dove vanno i soldi', o.spese, M, 84);
    pie('Da dove arrivano', o.entrate, M + (W - 2 * M) / 2, 84);
    footer();
    if (!o.conti.length) return;
    doc.addPage();
    page++;
    pie('Dove sono i soldi oggi', o.conti.filter((c) => c.cents > 0).sort((a, b) => b.cents - a.cents), M, M + 6, o.conti);
    footer();
  }

  /** Torta a ciambella con la legenda accanto. `legend` = voci da elencare, se diverse dalle fette. */
  function pie(title: string, slices: OverviewSlice[], x: number, top: number, legend: OverviewSlice[] = slices) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...accent);
    doc.text(pdfText(title), x, top);
    doc.setFont('helvetica', 'normal');
    const total = slices.reduce((t, s) => t + s.cents, 0);
    if (!total && !legend.length) {
      doc.setFontSize(10);
      doc.setTextColor(...muted);
      doc.text('Nessun movimento nel periodo.', x, top + 10);
      return;
    }
    const R = 27;
    const cx = x + R;
    const cy = top + 8 + R;
    let from = -Math.PI / 2;
    for (const s of total ? slices : []) {
      const to = from + (s.cents / total) * Math.PI * 2;
      const steps = Math.max(2, Math.ceil((to - from) / 0.05));
      const points: [number, number][] = [[cx, cy]];
      for (let k = 0; k <= steps; k++) {
        const a = from + ((to - from) * k) / steps;
        points.push([cx + R * Math.cos(a), cy + R * Math.sin(a)]);
      }
      const rel = points.slice(1).map((p, i) => [p[0] - points[i][0], p[1] - points[i][1]]);
      doc.setFillColor(s.color);
      doc.lines(rel, cx, cy, [1, 1], 'F', true);
      from = to;
    }
    doc.setFillColor(255, 255, 255);
    doc.circle(cx, cy, R * 0.55, 'F');
    const lx = x + 2 * R + 6;
    const lw = Math.min(70, (W - 2 * M) / 2 - 2 * R - 10);
    let ly = top + 10;
    doc.setFontSize(8.5);
    for (const s of legend) {
      if (ly > H - 16) break;
      doc.setFillColor(s.color);
      doc.circle(lx + 1.2, ly - 1.1, 1.3, 'F');
      doc.setTextColor(...ink);
      const value = formatCents(s.cents);
      let label = pdfText(s.label);
      const room = lw - doc.getTextWidth(pdfText(value)) - 6;
      if (doc.getTextWidth(label) > room) {
        while (label.length > 1 && doc.getTextWidth(`${label}…`) > room) label = label.slice(0, -1);
        label = `${label}…`;
      }
      doc.text(label, lx + 4, ly);
      doc.text(pdfText(value), lx + lw, ly, { align: 'right' });
      ly += 5.4;
    }
  }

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

  let y = 52;
  if (opts.overview) {
    drawOverview(opts.overview);
  } else {
    const mov = sheets.find((s) => s.name === 'Movimenti');
    const conti = sheets.find((s) => s.name === 'Conti');
    y = 52;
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
  }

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
