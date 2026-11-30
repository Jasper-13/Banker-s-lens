import { MAX_PDF_BYTES } from './limits';
import { buildRequest, DEFAULT_MODEL, TOOL_NAME } from './spec';

export interface ExtractEnv {
  ANTHROPIC_API_KEY?: string;
  EXTRACT_ACCESS_CODE?: string;
  ANTHROPIC_MODEL?: string;
}
export interface ServerRequest {
  method: string;
  accessCode: string | null;
  bodyText: string;
}
export interface ServerResult {
  status: number;
  body: Record<string, unknown>;
}
export type ServerFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

const UPSTREAM = 'https://api.anthropic.com/v1/messages';
const TIMEOUT_MS = 55_000;
const fail = (status: number, error: string): ServerResult => ({ status, body: { error } });

/** Compares every character whatever the result, so the time taken does not hint at how much of the code was right. */
function codeMatches(given: string, expected: string): boolean {
  let diff = given.length ^ expected.length;
  for (let i = 0; i < Math.max(given.length, expected.length); i++) diff |= (given.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  return diff === 0;
}

function looksLikePdf(b64: string): boolean {
  try {
    return atob(b64.slice(0, 8)).startsWith('%PDF');
  } catch {
    return false;
  }
}

/**
 * The whole server side of extraction, free of any Netlify types so it can be tested. It never returns the API key or
 * anything the AI service said beyond a plain status, and it does not log the document.
 */
export async function handleExtract(req: ServerRequest, env: ExtractEnv, fetchFn: ServerFetch): Promise<ServerResult> {
  if (req.method !== 'POST') return fail(405, 'Use POST.');
  if (!env.ANTHROPIC_API_KEY || !env.EXTRACT_ACCESS_CODE) return fail(503, 'PDF reading is not set up on this site. In Netlify, add ANTHROPIC_API_KEY and EXTRACT_ACCESS_CODE under Site configuration, Environment variables, then redeploy.');
  if (!req.accessCode || !codeMatches(req.accessCode, env.EXTRACT_ACCESS_CODE)) return fail(401, 'The access code was not accepted.');

  let body: { fileName?: unknown; pdfBase64?: unknown };
  try {
    body = JSON.parse(req.bodyText);
  } catch {
    return fail(400, 'The request was not valid.');
  }
  const b64 = typeof body.pdfBase64 === 'string' ? body.pdfBase64 : '';
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return fail(400, 'No PDF was sent.');
  if ((b64.length * 3) / 4 > MAX_PDF_BYTES) return fail(413, 'The PDF is too large. Keep it under about 4 MB, for example by saving only the pages with the financial statements.');
  if (!looksLikePdf(b64)) return fail(400, 'That file is not a PDF.');

  const model = env.ANTHROPIC_MODEL || DEFAULT_MODEL;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetchFn(UPSTREAM, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(buildRequest(b64, model)),
      signal: ctl.signal,
    });
    if (!r.ok) {
      if (r.status === 429 || r.status === 529) return fail(429, 'The AI service is busy or over its limit. Wait a minute and try again.');
      if (r.status === 401 || r.status === 403) return fail(502, 'The AI service did not accept the key set on this site.');
      if (r.status === 400 || r.status === 413) return fail(422, 'The AI service could not read this PDF. It may be password protected, too long or too large.');
      return fail(502, 'The AI service returned an error.');
    }
    const data = (await r.json()) as { content?: { type?: string; name?: string; input?: unknown }[]; stop_reason?: string; model?: string };
    if (data.stop_reason === 'max_tokens') return fail(422, 'The statements are too long to read in one go. Save only the pages with the financial statements and try again.');
    const block = data.content?.find((c) => c.type === 'tool_use' && c.name === TOOL_NAME);
    if (!block || block.input === undefined) return fail(502, 'The AI service did not return any figures.');
    return { status: 200, body: { input: block.input, model: typeof data.model === 'string' ? data.model : model } };
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') return fail(504, 'Reading the PDF took too long. Save only the pages with the financial statements and try again.');
    return fail(502, 'The AI service could not be reached.');
  } finally {
    clearTimeout(timer);
  }
}
