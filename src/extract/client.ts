import { ExtractError } from './types';
import { MAX_PDF_BYTES } from './limits';

export const EXTRACT_ENDPOINT = '/.netlify/functions/extract';

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Send a PDF to the site's own function and return what the model recorded. Throws ExtractError with a plain message. */
export async function extractFromPdf(file: { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> }, accessCode: string, fetchFn: FetchFn): Promise<{ input: unknown; model: string }> {
  if (file.size > MAX_PDF_BYTES) throw new ExtractError('The PDF is larger than about 4 MB. Save only the pages with the financial statements and try again.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== '%PDF') throw new ExtractError('That file is not a PDF.');
  let res;
  try {
    res = await fetchFn(EXTRACT_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-code': accessCode }, body: JSON.stringify({ fileName: file.name, pdfBase64: toBase64(bytes) }) });
  } catch {
    throw new ExtractError('Could not reach the site. Check your connection and try again.');
  }
  if (res.status === 404) throw new ExtractError('PDF reading is only available on the deployed Netlify site, not when the app is opened from a file or a plain static server.');
  let data: { error?: string; input?: unknown; model?: string } = {};
  try {
    const j = await res.json();
    if (j && typeof j === 'object') data = j as typeof data;
  } catch {
    /* an empty or non-JSON reply is handled below */
  }
  if (!res.ok) throw new ExtractError(data.error || 'Reading the PDF failed. Try again, or enter the figures by hand.');
  if (data.input === undefined) throw new ExtractError('The site returned no figures.');
  return { input: data.input, model: data.model ?? '' };
}
