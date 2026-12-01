// Chiamata diretta dal telefono al servizio AI scelto dall'utente, con la sua chiave.
// Nessun server di Quadra in mezzo: la richiesta parte dal dispositivo e va solo al fornitore scelto.
import type { AiProvider } from './engine';

export class AiError extends Error {}

export interface AiCall {
  provider: AiProvider;
  model: string;
  key: string;
  system: string;
  user: string;
  signal?: AbortSignal;
}

// I modelli Claude che accettano il ripiego automatico lato server se il modello scelto rifiuta la richiesta.
const FALLBACK_OK = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

export async function callAi(c: AiCall): Promise<string> {
  if (!c.key) throw new AiError('Manca la chiave API: inseriscila in Altro › Aiuto AI.');
  switch (c.provider) {
    case 'anthropic':
      return callAnthropic(c);
    case 'openai':
      return callOpenAi(c);
    case 'google':
      return callGoogle(c);
  }
}

async function callAnthropic(c: AiCall): Promise<string> {
  // caricato solo quando serve: chi non usa l'AI non scarica nemmeno il codice
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  // dangerouslyAllowBrowser: la chiave è dell'utente e resta sul suo dispositivo, non è una chiave di Quadra
  const client = new Anthropic({ apiKey: c.key, dangerouslyAllowBrowser: true, maxRetries: 2 });
  try {
    const fallback = FALLBACK_OK.has(c.model);
    const msg = await client.beta.messages.create(
      {
        model: c.model,
        max_tokens: 16000,
        system: c.system,
        messages: [{ role: 'user', content: c.user }],
        output_config: { effort: 'low' },
        ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      },
      { signal: c.signal },
    );
    if (msg.stop_reason === 'refusal') throw new AiError('Il modello ha rifiutato la richiesta. Riprova o usa la strada "copia e incolla".');
    if (msg.stop_reason === 'max_tokens') throw new AiError('Risposta troppo lunga: prova con meno movimenti alla volta.');
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
    if (!text.trim()) throw new AiError('Risposta vuota dal servizio AI.');
    return text;
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new AiError('Chiave Anthropic non valida o revocata.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new AiError('La chiave Anthropic non ha accesso a questo modello.');
    if (e instanceof Anthropic.NotFoundError) throw new AiError(`Modello "${c.model}" non trovato: scegline un altro in Altro › Aiuto AI.`);
    if (e instanceof Anthropic.RateLimitError) throw new AiError('Troppe richieste o credito esaurito sul conto Anthropic: riprova tra poco.');
    if (e instanceof Anthropic.APIConnectionError) throw new AiError('Nessuna connessione con Anthropic. Controlla la rete.');
    if (e instanceof Anthropic.APIError) throw new AiError(`Errore dal servizio Anthropic (${e.status ?? '?'}).`);
    throw e;
  }
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new AiError('Nessuna connessione con il servizio AI. Controlla la rete.');
  }
  const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new AiError('Chiave API non valida o senza accesso a questo modello.');
    if (res.status === 404) throw new AiError('Modello non trovato: scegline un altro in Altro › Aiuto AI.');
    if (res.status === 429) throw new AiError('Troppe richieste o credito esaurito: riprova tra poco.');
    throw new AiError(`Errore dal servizio AI (${res.status})${data?.error?.message ? `: ${data.error.message.slice(0, 160)}` : ''}.`);
  }
  return data;
}

async function callOpenAi(c: AiCall): Promise<string> {
  const data = (await postJson(
    'https://api.openai.com/v1/responses',
    { authorization: `Bearer ${c.key}` },
    { model: c.model, instructions: c.system, input: c.user, store: false },
    c.signal,
  )) as { output?: { type: string; content?: { type: string; text?: string }[] }[] };
  const text = (data.output ?? [])
    .flatMap((o) => (o.type === 'message' ? (o.content ?? []) : []))
    .flatMap((p) => (p.type === 'output_text' && p.text ? [p.text] : []))
    .join('\n');
  if (!text.trim()) throw new AiError('Risposta vuota dal servizio AI.');
  return text;
}

async function callGoogle(c: AiCall): Promise<string> {
  const data = (await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(c.model)}:generateContent`,
    { 'x-goog-api-key': c.key },
    { systemInstruction: { parts: [{ text: c.system }] }, contents: [{ role: 'user', parts: [{ text: c.user }] }], generationConfig: { responseMimeType: 'application/json' } },
    c.signal,
  )) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('\n');
  if (!text.trim()) throw new AiError('Risposta vuota dal servizio AI.');
  return text;
}
