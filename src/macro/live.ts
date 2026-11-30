/**
 * Live macro data. Pure functions (no browser or Netlify code) so they can be tested with fixed
 * responses. The Netlify function in netlify/functions/macro.ts calls fetchSnapshot with a real fetch and the
 * secret key from its environment. The browser only ever sees the result.
 *
 * Providers:
 *  - FRED (Federal Reserve Bank of St. Louis), needs a free API key in the FRED_API_KEY environment variable.
 *  - ExchangeRate-API open access endpoint (https://open.er-api.com), no key, once a day, attribution required.
 *
 * Nothing here is a source for CBN or NBS numbers. Those have no clean free API, so they are entered by hand.
 */
import { INDICATORS, isIsoDate, type IndicatorDef } from './indicators';

export interface LiveItem {
  value: number;
  asOf: string;
  source: string;
}

export interface LiveSnapshot {
  fetchedAt: string;
  items: Record<string, LiveItem>;
  /** indicator key -> short reason it could not be fetched. Never contains a secret. */
  errors: Record<string, string>;
}

export type FetchFn = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const FRED_BASE = 'https://api.stlouisfed.org/fred/series/observations';
export const FX_URL = 'https://open.er-api.com/v6/latest/USD';

export function fredUrl(seriesId: string, apiKey: string, limit = 10): string {
  const q = new URLSearchParams({ series_id: seriesId, api_key: apiKey, file_type: 'json', sort_order: 'desc', limit: String(limit) });
  return `${FRED_BASE}?${q.toString()}`;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Latest usable observation. FRED marks a missing value with a dot. Newest first because of sort_order=desc. */
export function parseFred(json: unknown, scale: number): { value: number; asOf: string } | null {
  const o = json as { observations?: { date?: unknown; value?: unknown }[] } | null;
  if (!o || !Array.isArray(o.observations)) return null;
  const rows = o.observations.filter((r) => typeof r.date === 'string' && isIsoDate(r.date as string));
  rows.sort((a, b) => (a.date as string < (b.date as string) ? 1 : -1));
  for (const r of rows) {
    const n = typeof r.value === 'string' ? Number(r.value) : r.value;
    if (typeof r.value === 'string' && r.value.trim() === '.') continue;
    if (isNum(n)) return { value: Number((n * scale).toPrecision(12)), asOf: r.date as string };
  }
  return null;
}

/** Rate for one currency from the ExchangeRate-API open access response, and the date of the update. */
export function parseFx(json: unknown, code: string): { value: number; asOf: string } | null {
  const o = json as { result?: unknown; rates?: Record<string, unknown>; time_last_update_unix?: unknown; time_last_update_utc?: unknown } | null;
  if (!o || o.result !== 'success' || !o.rates) return null;
  const rate = o.rates[code];
  if (!isNum(rate) || rate <= 0) return null;
  let asOf = '';
  if (isNum(o.time_last_update_unix)) asOf = new Date(o.time_last_update_unix * 1000).toISOString().slice(0, 10);
  else if (typeof o.time_last_update_utc === 'string') {
    const t = Date.parse(o.time_last_update_utc);
    if (!Number.isNaN(t)) asOf = new Date(t).toISOString().slice(0, 10);
  }
  return asOf ? { value: rate, asOf } : null;
}

function redact(msg: string, key: string | undefined): string {
  return key ? msg.split(key).join('[key]') : msg;
}

async function one(def: IndicatorDef, fetchFn: FetchFn, env: { FRED_API_KEY?: string }): Promise<LiveItem> {
  const live = def.live!;
  if (live.provider === 'fred') {
    const key = env.FRED_API_KEY?.trim();
    if (!key) throw new Error('FRED_API_KEY is not set in the Netlify environment variables');
    const res = await fetchFn(fredUrl(live.id, key));
    if (!res.ok) throw new Error(`FRED answered with status ${res.status}`);
    const parsed = parseFred(await res.json(), live.scale);
    if (!parsed) throw new Error(`FRED series ${live.id} had no usable recent value`);
    return { ...parsed, source: `FRED series ${live.id} (Federal Reserve Bank of St. Louis)` };
  }
  const res = await fetchFn(FX_URL);
  if (!res.ok) throw new Error(`Exchange rate service answered with status ${res.status}`);
  const parsed = parseFx(await res.json(), live.code);
  if (!parsed) throw new Error(`No ${live.code} rate in the exchange rate response`);
  return { ...parsed, source: 'ExchangeRate-API open access, once daily, aggregated market rate (exchangerate-api.com)' };
}

/** Fetch every indicator that has a live source. One failure never blocks the others. */
export async function fetchSnapshot(fetchFn: FetchFn, env: { FRED_API_KEY?: string }, now = new Date()): Promise<LiveSnapshot> {
  const items: Record<string, LiveItem> = {};
  const errors: Record<string, string> = {};
  await Promise.all(
    INDICATORS.filter((d) => d.live).map(async (d) => {
      try {
        items[d.key] = await one(d, fetchFn, env);
      } catch (e) {
        errors[d.key] = redact((e as Error).message || 'Fetch failed', env.FRED_API_KEY?.trim());
      }
    }),
  );
  return { fetchedAt: now.toISOString(), items, errors };
}
