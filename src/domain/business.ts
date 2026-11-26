// Profilo dell'impresa (agricola o no) e categorie d'impresa. Le regole fiscali per anno arrivano nella tappa 2d:
// qui c'è solo ciò che serve a separare casa e impresa.
import type { Db } from '../db/database';
import type { Scope } from './types';

export type Regime = 'agri_esonero' | 'agri_art34' | 'agri_ordinario' | 'forfettario' | 'semplificato';
export type InpsGestione = 'cd_iap' | 'artigiani' | 'commercianti' | 'gestione_separata' | 'cassa' | 'nessuna';

export const REGIMES: { value: Regime; label: string; agri: boolean }[] = [
  { value: 'agri_esonero', label: 'Agricolo, regime di esonero (fino a 7.000 €)', agri: true },
  { value: 'agri_art34', label: 'Agricolo, regime speciale IVA (art. 34)', agri: true },
  { value: 'agri_ordinario', label: 'Agricolo, IVA ordinaria', agri: true },
  { value: 'forfettario', label: 'Forfettario', agri: false },
  { value: 'semplificato', label: 'Semplificato o ordinario', agri: false },
];
export const GESTIONI: { value: InpsGestione; label: string }[] = [
  { value: 'cd_iap', label: 'Coltivatori diretti / IAP' },
  { value: 'artigiani', label: 'Artigiani' },
  { value: 'commercianti', label: 'Commercianti' },
  { value: 'gestione_separata', label: 'Gestione separata' },
  { value: 'cassa', label: 'Cassa professionale' },
  { value: 'nessuna', label: 'Nessuna (già coperto da lavoro dipendente)' },
];

export interface BusinessProfile {
  name: string;
  regime: Regime;
  inps: InpsGestione;
  /** coefficiente di redditività ATECO, solo forfettario (es. 0.67) */
  coefficient?: number | null;
  /** primo anno di attività (per il 5% del forfettario) */
  start_year?: number | null;
  /** partita IVA dell'impresa: serve a capire se una fattura è emessa o ricevuta */
  vat_number?: string | null;
  /** liquidazione IVA */
  vat_period?: 'mensile' | 'trimestrale';
  /** percentuale di compensazione prevalente (regime speciale agricolo), es. 7.3 */
  comp_rate?: number | null;
  /** soggetto ISA: acconti 50% + 50% invece di 40% + 60% */
  isa?: boolean;
  /** riduzione contributiva del 35% per forfettari artigiani/commercianti */
  riduzione35?: boolean;
  /** gestione separata con aliquota ridotta (pensionati o già iscritti a un'altra cassa) */
  gs_ridotta?: boolean;
  /** contributi annui da avviso INPS o dalla cassa (CD/IAP, casse professionali) */
  inps_annual_cents?: number | null;
  /** redditi catastali dei terreni (non rivalutati), somma di tutte le particelle */
  rendita_dominicale_cents?: number | null;
  rendita_agraria_cents?: number | null;
  /** altri redditi IRPEF dell'anno (stipendio, pensione…): servono a trovare lo scaglione giusto */
  other_income_cents?: number | null;
  /** addizionali regionale + comunale, in percentuale */
  addizionali_pct?: number | null;
  /** imposta dell'anno scorso (per gli acconti); vuoto = la stima dall'app */
  prev_tax_cents?: number | null;
  prev_acconti_cents?: number | null; // acconti IRPEF o sostitutiva versati per l'anno scorso
}

export const isAgricultural = (p: BusinessProfile | null) => !!p && REGIMES.find((r) => r.value === p.regime)?.agri === true;

export function businessProfile(db: Db): BusinessProfile | null {
  const raw = db.getMeta('business_profile');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as BusinessProfile;
  } catch {
    return null;
  }
}

interface Group {
  name: string;
  kind: 'entrata' | 'uscita';
  children: string[];
}

const COMMON_COSTS = ['Merci e materiali', 'Carburante', 'Manodopera e collaboratori', 'Servizi e lavori di terzi', 'Manutenzioni e attrezzi', 'Affitti e canoni', 'Utenze', 'Assicurazioni', 'Commercialista e consulenze', 'Banca e commissioni', 'Imposte e contributi', 'IVA versata', 'Investimenti (macchine, impianti)', 'Rate dei finanziamenti', 'Altri costi'];

export function businessCategories(agri: boolean): Group[] {
  return [
    {
      name: 'Impresa: ricavi',
      kind: 'entrata',
      children: agri
        ? ['Vendita prodotti', 'Vendite dirette e mercati', 'Lavori per terzi (contoterzismo)', 'Agriturismo e attività connesse', 'Contributi PAC e pubblici', 'Altri ricavi']
        : ['Vendite', 'Prestazioni e servizi', 'Contributi pubblici', 'Altri ricavi'],
    },
    {
      name: 'Impresa: costi',
      kind: 'uscita',
      children: agri
        ? ['Sementi e piantine', 'Concimi e fitofarmaci', 'Mangimi e veterinario', 'Gasolio agricolo', 'Acqua e irrigazione', 'Affitto terreni', ...COMMON_COSTS.filter((c) => c !== 'Carburante' && c !== 'Affitti e canoni')]
        : COMMON_COSTS,
    },
  ];
}

/** Salva il profilo e crea le categorie d'impresa che mancano (non tocca quelle esistenti). */
export function saveBusinessProfile(db: Db, p: BusinessProfile) {
  db.transaction(() => {
    db.setMeta('business_profile', JSON.stringify({ ...p, name: p.name.trim() }));
    for (const g of businessCategories(isAgricultural(p))) {
      let gid = db.get<{ id: number }>('SELECT id FROM categories WHERE parent_id IS NULL AND name = ?', [g.name])?.id;
      if (!gid) gid = db.run('INSERT INTO categories (name, parent_id, kind, scope) VALUES (?, NULL, ?, ?)', [g.name, g.kind, 'impresa'], false);
      for (const c of g.children) {
        db.run('INSERT OR IGNORE INTO categories (name, parent_id, kind, scope) VALUES (?, ?, ?, ?)', [c, gid, g.kind, 'impresa'], false);
      }
    }
  });
}

export function hasBusinessAccounts(db: Db): boolean {
  return (db.get<{ n: number }>("SELECT COUNT(*) AS n FROM accounts WHERE scope = 'impresa' AND archived = 0")?.n ?? 0) > 0;
}

export type ScopeFilter = Scope | 'tutto';
