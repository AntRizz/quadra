import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Db } from '../src/db/database';
import * as repo from '../src/domain/repo';
import * as ai from '../src/ai/engine';
import { callAi } from '../src/ai/providers';
import { applyMapping } from '../src/import/mapping';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

// solo dati inventati
const row = (date: string, amount_cents: number, description: string, i: number) => ({ date, amount_cents, description, currency: 'EUR', import_hash: `h${i}`, sourceRow: i });

function setup() {
  const db = Db.create(SQL);
  const a = repo.createAccount(db, { name: 'Conto prova', kind: 'conto', opening_balance_cents: 0 });
  repo.importRows(db, a, [
    row('2026-10-01', -2350, 'POS 1234 ORTOFRUTTA ESEMPIO SRL CARTA 5179********1234', 1),
    row('2026-10-02', -50000, 'BONIFICO A MARIO ESEMPIO IT60X0542811101000000123456', 2),
    row('2026-10-03', -2490, 'POS 1234 ORTOFRUTTA ESEMPIO SRL', 3),
  ], 'prova.csv');
  const ids = db.all<{ id: number }>("SELECT id FROM transactions WHERE review IS NOT NULL ORDER BY date").map((r) => r.id);
  const uscite = repo.categoryOptions(repo.listCategories(db)).filter((o) => o.kind === 'uscita');
  const entrata = repo.categoryOptions(repo.listCategories(db)).find((o) => o.kind === 'entrata')!;
  return { db, a, ids, cat1: uscite[0].id, cat2: uscite[1].id, entrata: entrata.id };
}

describe('aiuto AI: impostazioni', () => {
  it('spento di default, chiave solo nel database', () => {
    const db = Db.create(SQL);
    expect(ai.aiSettings(db).enabled).toBe(false);
    expect(ai.effectiveMode(db)).toBe('copia');
    ai.saveAiSettings(db, { ...ai.DEFAULT_AI, enabled: true, mode: 'chiave' });
    expect(ai.effectiveMode(db)).toBe('copia'); // senza chiave resta il copia e incolla
    ai.setAiKey(db, ' sk-ant-prova ');
    expect(ai.aiKey(db)).toBe('sk-ant-prova');
    expect(ai.effectiveMode(db)).toBe('chiave');
  });
});

describe('aiuto AI: dati inviati', () => {
  it('toglie IBAN, carte, codici ed email', () => {
    const m = ai.maskSensitive('BONIFICO A MARIO IT60X0542811101000000123456 rif 123456789012 mario@esempio.it CARTA 5179********1234');
    expect(m).not.toMatch(/IT60|123456789012|mario@|5179/);
    expect(m).toContain('MARIO');
    expect(m).toContain('rif');
  });

  it('prompt con categorie, movimenti ripuliti e formato comune alle due strade', () => {
    const { db, ids } = setup();
    const ctx = ai.buildContext(db, ids);
    expect(ctx.items).toHaveLength(3);
    const app = ai.buildCategorizePrompt(ctx, 'app');
    const chat = ai.chatPrompt(ctx);
    expect(app.user).toContain('n;data;importo;descrizione;conto');
    expect(app.user).not.toContain('IT60X0542811101000000123456');
    expect(app.system).toContain('"quadra_ai": 1');
    expect(chat).toContain('"quadra_ai": 1');
    expect(chat).toContain('Prima fai all\'utente le domande');
    expect(app.system).toContain('SOLO con il JSON');
  });
});

describe('aiuto AI: lettura della risposta', () => {
  it('JSON dentro un blocco ```json con testo intorno, domande e uguale_a', () => {
    const { db, ids, cat1, cat2 } = setup();
    const ctx = ai.buildContext(db, ids);
    const text = `Ecco il risultato:\n\`\`\`json\n${JSON.stringify({
      quadra_ai: 1,
      movimenti: [
        { n: 1, categoria: `C${cat1}`, sicurezza: 'alta', regola: 'ortofrutta esempio' },
        { n: 2, categoria: null, sicurezza: 'bassa', domanda: 'Affitto o prestito?', opzioni: [`C${cat1}`, `C${cat2}`, 'giroconto'] },
        { n: 3, uguale_a: 1 },
        { n: 99, categoria: `C${cat1}` },
      ],
    })}\n\`\`\`\nFammi sapere!`;
    const ps = ai.parseCategorizeResponse(text, ctx);
    expect(ps).toHaveLength(3);
    expect(ps[0].choice).toEqual({ kind: 'categoria', category_id: cat1 });
    expect(ps[0].pattern).toBe('ortofrutta esempio');
    expect(ps[1].choice).toBeNull();
    expect(ps[1].question).toBe('Affitto o prestito?');
    expect(ps[1].options).toHaveLength(3);
    expect(ps[2].choice).toEqual({ kind: 'categoria', category_id: cat1 });
  });

  it('scarta categorie inesistenti o col segno sbagliato e regole generiche', () => {
    const { db, ids, entrata } = setup();
    const ctx = ai.buildContext(db, ids);
    const ps = ai.parseCategorizeResponse(JSON.stringify({ movimenti: [{ n: 1, categoria: `C${entrata}`, regola: 'pos' }, { n: 2, categoria: 'C99999', regola: 'non presente' }] }), ctx);
    expect(ps[0].choice).toBeNull();
    expect(ps[0].pattern).toBeNull();
    expect(ps[1].choice).toBeNull();
    expect(ps[1].pattern).toBeNull();
  });

  it('errore chiaro se manca il JSON', () => {
    const { db, ids } = setup();
    expect(() => ai.parseCategorizeResponse('Ciao, ho alcune domande per te.', ai.buildContext(db, ids))).toThrow(/JSON finale/);
  });
});

describe('aiuto AI: salvataggio e regole', () => {
  it('salva le scelte, crea le regole e il prossimo import le usa', () => {
    const { db, a, ids, cat1 } = setup();
    const ctx = ai.buildContext(db, ids);
    const res = ai.applyDecisions(db, [
      { id: ctx.items[0].id, description: ctx.items[0].description, amount_cents: ctx.items[0].amount_cents, choice: { kind: 'categoria', category_id: cat1 }, remember: 'Ortofrutta Esempio' },
      { id: ctx.items[1].id, description: ctx.items[1].description, amount_cents: ctx.items[1].amount_cents, choice: { kind: 'giroconto' }, remember: null },
      // stessa regola due volte: se ne crea una sola
      { id: ctx.items[2].id, description: ctx.items[2].description, amount_cents: ctx.items[2].amount_cents, choice: { kind: 'categoria', category_id: cat1 }, remember: 'ortofrutta esempio' },
    ]);
    expect(res).toEqual({ saved: 3, rules: 1 });
    const t = db.all<{ category_id: number | null; is_transfer: number; review: string | null; category_source: string | null }>('SELECT category_id, is_transfer, review, category_source FROM transactions ORDER BY date');
    expect(t[0]).toMatchObject({ category_id: cat1, review: null, category_source: 'manuale' });
    expect(t[1]).toMatchObject({ is_transfer: 1, category_id: null, review: null });
    const s = repo.importRows(db, a, [row('2026-11-01', -1800, 'POS 9999 ORTOFRUTTA ESEMPIO SRL', 10)], 'novembre.csv');
    expect(s.categorized).toBe(1);
    expect(db.get<{ category_id: number; category_source: string }>("SELECT category_id, category_source FROM transactions WHERE import_hash = 'h10'")).toMatchObject({ category_id: cat1, category_source: 'regola' });
  });
});

describe('aiuto AI: colonne', () => {
  it('legge la mappatura proposta e la applica', () => {
    const grid = [
      ['Estratto conto prova'],
      ['Data', 'Valuta', 'Descrizione', 'Uscite', 'Entrate'],
      ['01/10/2026', '01/10/2026', 'SPESA ESEMPIO', '12,50', ''],
      ['02/10/2026', '02/10/2026', 'ACCREDITO ESEMPIO', '', '100,00'],
    ];
    const p = ai.buildColumnsPrompt(grid, 'app');
    expect(p.user).toContain('riga 2: [1] Data');
    const m = ai.parseColumnsResponse(JSON.stringify({ colonne: { riga_intestazione: 2, data: 1, descrizione: [3], importo: null, dare: 4, avere: 5, ordine_data: 'gg/mm', inverti_segni: false } }), grid);
    expect(m).toMatchObject({ headerRow: 1, date: 0, description: [2], amount: null, debit: 3, credit: 4, dateOrder: 'dmy' });
    const parsed = applyMapping(grid, m);
    expect(parsed.rows.map((r) => r.amount_cents)).toEqual([-1250, 10000]);
    expect(() => ai.parseColumnsResponse('{"colonne":{"data":9}}', grid)).toThrow();
  });
});

describe('aiuto AI: chiamate ai fornitori', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('OpenAI e Gemini: richiesta corretta e testo estratto', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const body = url.includes('openai')
        ? { output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: '{"movimenti":[]}' }] }] }
        : { candidates: [{ content: { parts: [{ text: '{"movimenti":[]}' }] } }] };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    expect(await callAi({ provider: 'openai', model: 'gpt-6.1-terra', key: 'k1', system: 'S', user: 'U' })).toBe('{"movimenti":[]}');
    expect(await callAi({ provider: 'google', model: 'gemini-3.6-flash', key: 'k2', system: 'S', user: 'U' })).toBe('{"movimenti":[]}');
    expect(calls[0].url).toBe('https://api.openai.com/v1/responses');
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ model: 'gpt-6.1-terra', instructions: 'S', input: 'U', store: false });
    expect(calls[1].url).toContain('generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent');
    expect((calls[1].init.headers as Record<string, string>)['x-goog-api-key']).toBe('k2');
  });

  it('errore leggibile con chiave sbagliata', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"error":{"message":"bad key"}}', { status: 401 }));
    await expect(callAi({ provider: 'openai', model: 'x', key: 'k', system: 'S', user: 'U' })).rejects.toThrow(/Chiave API non valida/);
  });

  it('Claude: modello, effort basso, ripiego automatico, nessuna chiamata senza chiave', async () => {
    await expect(callAi({ provider: 'anthropic', model: 'claude-opus-5-5', key: '', system: 'S', user: 'U' })).rejects.toThrow(/Manca la chiave/);
    let sent: Record<string, unknown> = {};
    let headers: Headers = new Headers();
    vi.stubGlobal('fetch', async (url: string | Request, init?: RequestInit) => {
      const req = new Request(url, init);
      sent = JSON.parse(await req.text());
      headers = req.headers;
      return new Response(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: '{"movimenti":[]}' }], usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    expect(await callAi({ provider: 'anthropic', model: 'claude-opus-5-5', key: 'sk-ant-prova', system: 'S', user: 'U' })).toBe('{"movimenti":[]}');
    expect(sent).toMatchObject({ model: 'claude-opus-5-5', system: 'S', fallbacks: 'default', output_config: { effort: 'low' } });
    expect(headers.get('authorization')).toBe('Bearer sk-ant-prova');
    expect(headers.get('anthropic-dangerous-direct-browser-access')).toBe('true');
    expect(headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
  });
});
