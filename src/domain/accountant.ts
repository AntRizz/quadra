// Pacchetto per il commercialista: un riepilogo leggibile (HTML stampabile in PDF) e i CSV di dettaglio dell'anno.
import type { Db } from '../db/database';
import { businessProfile, REGIMES } from './business';
import { legs } from './ambiti';
import { listInvoices } from './invoices';
import * as tax from './tax';
import * as fin from './finance';
import * as fisco from './fisco';
import { amortization } from './plans';
import { todayIso } from './dates';
import { formatCents } from './money';
import { makeZip } from './zip';
import { opsCsv, registerCsv } from './campaign';

const esc = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const eur = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));
export function csv(head: string[], rows: unknown[][]): string {
  return '﻿' + [head.join(';'), ...rows.map((r) => r.map(esc).join(';'))].join('\r\n') + '\r\n';
}
const html = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface PackageSummary {
  year: number;
  name: string;
  regime: string;
  vat_number: string | null;
  revenue: number;
  costs: number;
  invoices_out: number;
  invoices_in: number;
  receipts_days: number;
  vat_due: number;
  acconto_iva: number;
  estimate: tax.Estimate | null;
  f24: tax.F24Item[];
  depreciation: number;
  assets: number;
  loan_interest: number;
  loan_residual: number;
  imu: number;
  to_collect: number;
  owner_draws: number; // prelievi del titolare dall'impresa
  checks: string[]; // cose da sistemare prima di mandarlo
}

export function packageSummary(db: Db, year: number, today = todayIso()): PackageSummary | null {
  const p = businessProfile(db);
  if (!p) return null;
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const flows = tax.yearFlows(db, year, today);
  const vat = tax.vatLiquidation(db, year) ?? [];
  const acc = tax.accontoIva(db, year);
  const assets = fin.listAssets(db, year);
  let interest = 0, residual = 0;
  for (const { loan } of fin.businessLoans(db, today)) {
    const plan = amortization(loan);
    interest += plan.filter((r) => r.date.startsWith(String(year))).reduce((s, r) => s + r.interest_cents, 0);
    residual += plan.filter((r) => r.date <= to).at(-1)?.residual_cents ?? loan.principal_cents;
  }
  const imu = fisco.listProperties(db).filter((x) => x.scope === 'impresa').reduce((s, x) => s + x.imu.yearly, 0);
  const draws = legs(db, from, to, 'impresa').filter((l) => l.kind === 'ext').reduce((s, l) => s + l.amount_cents, 0);
  const inv = listInvoices(db, { year });
  const uncategorized = db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM transactions t JOIN accounts a ON a.id = t.account_id
     WHERE a.scope = 'impresa' AND t.category_id IS NULL AND t.is_transfer = 0 AND t.date BETWEEN ? AND ?`, [from, to])!.n;
  const unpaidIn = inv.filter((i) => i.direction === 'ricevuta' && !i.paid_date).length;
  const checks: string[] = [];
  if (uncategorized) checks.push(`${uncategorized} movimenti dei conti dell'impresa senza categoria.`);
  if (unpaidIn) checks.push(`${unpaidIn} fatture ricevute non abbinate a un pagamento: nel regime di cassa contano solo quelle pagate.`);
  if (!p.vat_number && tax.vatMode(p) !== 'nessuna') checks.push('Manca la partita IVA nel profilo.');
  if (p.regime === 'agri_art34' && p.comp_rate == null) checks.push('Manca la percentuale di compensazione IVA nel profilo.');
  return {
    year,
    name: p.name,
    regime: REGIMES.find((r) => r.value === p.regime)?.label ?? p.regime,
    vat_number: p.vat_number ?? null,
    revenue: flows.revenue,
    costs: flows.costs,
    invoices_out: inv.filter((i) => i.direction === 'emessa').length,
    invoices_in: inv.filter((i) => i.direction === 'ricevuta').length,
    receipts_days: vat.reduce((s, r) => s + r.receipts, 0),
    vat_due: vat.reduce((s, r) => s + r.pay, 0),
    acconto_iva: acc?.amount ?? 0,
    estimate: tax.estimateYear(db, year, today, false),
    f24: tax.f24Schedule(db, year, today),
    depreciation: assets.reduce((s, a) => s + a.quota_year, 0),
    assets: assets.length,
    loan_interest: interest,
    loan_residual: residual,
    imu,
    to_collect: flows.to_collect,
    owner_draws: -draws,
    checks,
  };
}

/** File CSV del pacchetto (separatore ;, importi con la virgola, si aprono in Excel). */
export function packageFiles(db: Db, year: number, today = todayIso()): { name: string; data: string }[] {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const out: { name: string; data: string }[] = [];
  const cats = new Map(db.all<{ id: number; name: string }>('SELECT id, name FROM categories').map((c) => [c.id, c.name]));
  const accs = new Map(db.all<{ id: number; name: string }>('SELECT id, name FROM accounts').map((a) => [a.id, a.name]));
  const linked = new Map(db.all<{ id: number; n: string }>("SELECT paid_tx_id AS id, number AS n FROM invoices WHERE paid_tx_id IS NOT NULL").map((r) => [r.id, r.n]));
  const ls = legs(db, from, to, 'impresa').sort((a, b) => a.date.localeCompare(b.date));
  out.push({
    name: `movimenti-impresa-${year}.csv`,
    data: csv(['Data', 'Conto', 'Descrizione', 'Importo', 'Categoria', 'Tipo', 'Fattura abbinata'],
      ls.filter((l) => l.kind !== 'skip').map((l) => [l.date, accs.get(l.account_id), l.description, eur(l.amount_cents), l.category_id ? cats.get(l.category_id) : '',
        l.kind === 'ext' ? 'Prelievo o apporto del titolare' : 'Movimento', linked.get(l.id) ?? ''])),
  });
  const inv = listInvoices(db, { year });
  for (const dir of ['emessa', 'ricevuta'] as const) {
    out.push({
      name: `fatture-${dir === 'emessa' ? 'emesse' : 'ricevute'}-${year}.csv`,
      data: csv(['Data', 'Numero', 'Tipo documento', 'Controparte', 'P.IVA controparte', 'Imponibile', 'IVA', 'Totale', 'Ritenuta', 'Scadenza', 'Pagata il', 'IVA detraibile'],
        inv.filter((i) => i.direction === dir).sort((a, b) => a.date.localeCompare(b.date)).map((i) => [i.date, i.number, i.doc_type, i.counterpart, i.counterpart_vat, eur(i.taxable_cents), eur(i.vat_cents), eur(i.total_cents), eur(i.withholding_cents), i.due_date, i.paid_date, i.vat_deductible ? 'sì' : 'no'])),
    });
  }
  const vat = tax.vatLiquidation(db, year);
  if (vat) out.push({
    name: `liquidazioni-iva-${year}.csv`,
    data: csv(['Periodo', 'Dal', 'Al', 'IVA vendite', 'IVA detraibile', 'Credito precedente', 'Acconto dicembre', 'Interessi', 'Da versare', 'Scadenza', 'Riporto'],
      vat.map((r) => [r.label, r.from, r.to, eur(r.sales_vat), eur(r.purchase_vat), eur(r.carry_in), eur(r.acconto), eur(r.interest), eur(r.pay), r.due, eur(r.carry_out)])),
  });
  const rec = fisco.listReceipts(db, from, to).reverse();
  if (rec.length) out.push({
    name: `corrispettivi-${year}.csv`,
    data: csv(['Data', 'Incasso lordo', 'Aliquota IVA', 'Imponibile', 'IVA', 'Note'], rec.map((r) => { const s = fisco.scorporo(r.gross_cents, r.vat_rate); return [r.date, eur(r.gross_cents), r.vat_rate, eur(s.taxable), eur(s.vat), r.notes]; })),
  });
  const assets = fin.listAssets(db, year);
  if (assets.length) out.push({
    name: `beni-ammortamenti-${year}.csv`,
    data: csv(['Bene', 'Tipo', 'Acquistato il', 'Costo', 'Aliquota %', `Quota ${year}`, 'Valore residuo', 'Venduto il', 'Prezzo di vendita', 'Plus/minusvalenza'],
      assets.map((a) => [a.asset.name, fin.ASSET_CATEGORIES.find((c) => c.value === a.asset.category)?.label ?? a.asset.category, a.asset.purchase_date, eur(a.asset.cost_cents), a.asset.rate, eur(a.quota_year), eur(a.residual), a.asset.sold_date, eur(a.asset.sale_cents), eur(a.gain)])),
  });
  const loans = fin.businessLoans(db, today);
  if (loans.length) out.push({
    name: `finanziamenti-rate-${year}.csv`,
    data: csv(['Finanziamento', 'Banca', 'Data rata', 'Rata', 'Quota capitale', 'Quota interessi', 'Debito residuo'],
      loans.flatMap(({ loan }) => amortization(loan).filter((r) => r.date.startsWith(String(year))).map((r) => [loan.name, loan.lender, r.date, eur(r.payment_cents), eur(r.principal_cents), eur(r.interest_cents), eur(r.residual_cents)]))),
  });
  const props = fisco.listProperties(db);
  if (props.length) out.push({
    name: `immobili-imu-${year}.csv`,
    data: csv(['Immobile', 'Tipo', 'Categoria', 'Rendita/dominicale/valore', 'Aliquota ‰', 'Quota %', 'Mesi', 'Ambito', 'Base imponibile', 'IMU annua', 'Esenzione'],
      props.map((x) => [x.name, fisco.PROPERTY_KINDS.find((k) => k.value === x.kind)?.label, x.cat_class, eur(x.value_cents), x.rate_permille, x.share_pct, x.months, x.scope, eur(x.imu.base), eur(x.imu.yearly), x.imu.reason ?? ''])),
  });
  if (db.get<{ n: number }>('SELECT COUNT(*) AS n FROM field_ops WHERE date BETWEEN ? AND ?', [from, to])!.n) {
    out.push({ name: `registro-trattamenti-${year}.csv`, data: registerCsv(db, year) });
    out.push({ name: `quaderno-campagna-${year}.csv`, data: opsCsv(db, year) });
  }
  out.push({
    name: `f24-${year}.csv`,
    data: csv(['Scadenza', 'Versamento', 'Importo', 'Stima'], tax.f24Schedule(db, year, today).map((f) => [f.date, f.title, eur(f.cents), f.estimated ? 'sì' : 'no'])),
  });
  return out;
}

/**
 * Riepilogo per il commercialista (scelta di Anto del 26/11: solo il PDF, niente file di dettaglio).
 * Restituisce il corpo HTML: l'app lo mostra a schermo e lo stampa o salva in PDF.
 */
export function summaryBody(db: Db, s: PackageSummary, today = todayIso()): string {
  const y = s.year;
  const from = `${y}-01-01`, to = `${y}-12-31`;
  const td = (v: unknown) => `<td>${html(v == null ? '' : String(v))}</td>`;
  const tr = (cells: unknown[]) => `<tr>${cells.map(td).join('')}</tr>`;
  const table = (head: string[], rows: unknown[][]) => rows.length ? `<table><thead><tr>${head.map((h) => `<th>${html(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(tr).join('')}</tbody></table>` : '<p class="rep-note">Nessun dato.</p>';
  const kv = (rows: [string, string][]) => `<table><tbody>${rows.map(([k, v]) => tr([k, v])).join('')}</tbody></table>`;
  const c = (x: number | null | undefined) => (x == null ? '' : formatCents(x));
  const d = (x: string | null | undefined) => (x ? x.split('-').reverse().join('/') : '');
  const e = s.estimate;
  const vat = tax.vatLiquidation(db, y) ?? [];
  const inv = listInvoices(db, { year: y }).sort((a, b) => a.date.localeCompare(b.date));
  const assets = fin.listAssets(db, y);
  const loans = fin.businessLoans(db, today);
  const props = fisco.listProperties(db).filter((x) => x.scope === 'impresa');
  const rec = fisco.receiptsVat(db, from, to);
  const sec = (title: string, body: string) => `<section class="rep-block"><h2>${html(title)}</h2>${body}</section>`;
  return [
    `<header class="rep-head"><div><div class="rep-brand">Quadra · per il commercialista</div><h1>${html(s.name)} · anno ${y}</h1></div><div class="rep-date">${html(s.regime)}${s.vat_number ? `<br>P.IVA ${html(s.vat_number)}` : ''}<br>creato il ${d(today)}</div></header>`,
    s.checks.length ? `<div class="notice warn"><b>Da sistemare:</b><ul>${s.checks.map((x) => `<li>${html(x)}</li>`).join('')}</ul></div>` : '',
    sec('Ricavi e costi (per cassa)', kv([['Ricavi incassati', c(s.revenue)], ['Costi pagati', c(s.costs)], ['Differenza', c(s.revenue - s.costs)], ['Fatture emesse non ancora incassate', c(s.to_collect)], ['Prelievi netti del titolare', c(s.owner_draws)]])),
    e ? sec('Stima di imposte e contributi', kv([['Reddito', c(e.income)], ['Contributi', c(e.contributions.total)], [e.kind === 'forfettario' ? 'Imposta sostitutiva' : 'IRPEF per l’impresa', c(e.tax)], ['Addizionali', c(e.surtax)], ['Totale', c(e.total)]])) : '',
    vat.length ? sec('Liquidazioni IVA', table(['Periodo', 'IVA vendite', 'IVA detraibile', 'Credito prec.', 'Acconto', 'Interessi', 'Da versare', 'Scadenza'],
      vat.map((r) => [r.label, c(r.sales_vat), c(r.purchase_vat), c(r.carry_in), c(r.acconto), c(r.interest), c(r.pay), d(r.due)]))) : '',
    rec.length ? sec('Corrispettivi', table(['Aliquota', 'Giorni', 'Incassato', 'Imponibile', 'IVA'], rec.map((r) => [`${r.rate}%`, r.days, c(r.gross), c(r.taxable), c(r.vat)]))) : '',
    sec(`Fatture emesse (${s.invoices_out})`, table(['Data', 'Numero', 'Cliente', 'Imponibile', 'IVA', 'Incassata il'],
      inv.filter((i) => i.direction === 'emessa').map((i) => [d(i.date), i.number, i.counterpart, c(i.taxable_cents), c(i.vat_cents), d(i.paid_date)]))),
    sec(`Fatture ricevute (${s.invoices_in})`, table(['Data', 'Numero', 'Fornitore', 'Imponibile', 'IVA', 'Pagata il'],
      inv.filter((i) => i.direction === 'ricevuta').map((i) => [d(i.date), i.number, i.counterpart, c(i.taxable_cents), c(i.vat_cents), d(i.paid_date)]))),
    assets.length ? sec('Beni strumentali e ammortamenti', table(['Bene', 'Acquisto', 'Costo', 'Aliquota', `Quota ${y}`, 'Residuo'],
      assets.map((a) => [a.asset.name, d(a.asset.purchase_date), c(a.asset.cost_cents), `${a.asset.rate}%`, c(a.quota_year), c(a.residual)]))) : '',
    loans.length ? sec('Finanziamenti', table(['Finanziamento', 'Banca', `Rate ${y}`, `Interessi ${y}`, 'Residuo a fine anno'],
      loans.map(({ loan }) => {
        const plan = amortization(loan);
        const inY = plan.filter((r) => r.date.startsWith(String(y)));
        return [loan.name, loan.lender, c(inY.reduce((t, r) => t + r.payment_cents, 0)), c(inY.reduce((t, r) => t + r.interest_cents, 0)), c(plan.filter((r) => r.date <= to).at(-1)?.residual_cents ?? loan.principal_cents)];
      }))) : '',
    props.length ? sec('Immobili dell’impresa e IMU', table(['Immobile', 'Categoria', 'Base imponibile', 'Aliquota', 'IMU annua'],
      props.map((x) => [x.name, x.cat_class ?? fisco.PROPERTY_KINDS.find((k) => k.value === x.kind)?.label, c(x.imu.base), `${x.rate_permille}‰`, x.imu.reason ? 'esente' : c(x.imu.yearly)]))) : '',
    sec('Versamenti F24 dell’anno', table(['Scadenza', 'Versamento', 'Importo'], s.f24.map((f) => [d(f.date), f.title + (f.estimated ? ' (stima)' : ''), c(f.cents)]))),
    `<p class="rep-foot">Stime gestionali calcolate dai dati inseriti in Quadra: non sostituiscono la contabilità né la dichiarazione. Gli XML delle fatture sono nel cassetto fiscale dell’Agenzia delle Entrate.</p>`,
  ].join('\n');
}

export function buildPackageZip(db: Db, year: number, today = todayIso()): { zip: Uint8Array; summary: PackageSummary; html: string } | null {
  const s = packageSummary(db, year, today);
  if (!s) return null;
  const files = packageFiles(db, year, today);
  const h = `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${html(s.name)} · ${year}</title></head><body>${summaryBody(db, s, today)}</body></html>`;
  return { zip: makeZip([{ name: 'riepilogo.html', data: h }, ...files]), summary: s, html: h };
}
