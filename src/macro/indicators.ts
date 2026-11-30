/**
 * Macro indicators: the domestic (Nigeria, CBN) and global numbers that feed scenarios and the
 * cost of funds. Rules, the same as for credit parameters:
 *
 *  - Nothing is typed in from memory. Every indicator starts empty. The analyst enters a value, or the
 *    app fetches one through the Netlify function.
 *  - Every value carries a source and an as-of date. A manual value without both is flagged incomplete.
 *  - A manual value always beats a live one, and the screen and the Excel file both show which is in use.
 *  - Percent indicators are stored as fractions (0.27 means 27%), like every other rate in the app.
 */
export type MacroFmt = 'pct2' | 'num2';
export type MacroGroup = 'Domestic' | 'Global';

export interface IndicatorDef {
  /** Permanent key. Saved in the browser, in backups and in the Code column of the Macro sheet. */
  key: string;
  label: string;
  group: MacroGroup;
  fmt: MacroFmt;
  /** Unit shown beside the value. Empty for percentages. */
  unit: string;
  /** Where the analyst can find the number. A pointer, never a value. */
  where: string;
  /** A value older than this many days is shown as stale. */
  staleDays: number;
  /** Set when the Netlify function can fetch it. */
  live?: { provider: 'fred'; id: string; scale: number } | { provider: 'fx'; code: string };
}

export const MACRO_GROUPS: MacroGroup[] = ['Domestic', 'Global'];

export const INDICATORS: IndicatorDef[] = [
  { key: 'mpr', label: 'Monetary Policy Rate (MPR)', group: 'Domestic', fmt: 'pct2', unit: '', where: 'CBN Monetary Policy Committee communique, cbn.gov.ng', staleDays: 120 },
  { key: 'inflation', label: 'Headline inflation, year on year', group: 'Domestic', fmt: 'pct2', unit: '', where: 'NBS Consumer Price Index release, nigerianstat.gov.ng', staleDays: 45 },
  { key: 'fx_official', label: 'Naira per US dollar, official market', group: 'Domestic', fmt: 'num2', unit: 'NGN per USD', where: 'CBN or FMDQ official closing rate. The live fetch uses an aggregated market rate, so overwrite it with the official rate if you need that exactly.', staleDays: 5, live: { provider: 'fx', code: 'NGN' } },
  { key: 'fx_parallel', label: 'Naira per US dollar, parallel market', group: 'Domestic', fmt: 'num2', unit: 'NGN per USD', where: 'Your own dealer quotes. There is no official source and no free data feed.', staleDays: 7 },
  { key: 'tbill_364', label: '364-day Treasury bill yield', group: 'Domestic', fmt: 'pct2', unit: '', where: 'CBN or DMO auction results, or FMDQ', staleDays: 21 },
  { key: 'fgn_10y', label: 'FGN bond yield, about 10 years', group: 'Domestic', fmt: 'pct2', unit: '', where: 'FMDQ or DMO bond market data', staleDays: 21 },
  { key: 'reserves', label: 'External reserves', group: 'Domestic', fmt: 'num2', unit: 'USD billion', where: 'CBN website, external reserves page', staleDays: 21 },
  { key: 'fed_funds', label: 'US federal funds effective rate', group: 'Global', fmt: 'pct2', unit: '', where: 'Federal Reserve, or FRED series DFF', staleDays: 7, live: { provider: 'fred', id: 'DFF', scale: 0.01 } },
  { key: 'ust_10y', label: 'US 10-year Treasury yield', group: 'Global', fmt: 'pct2', unit: '', where: 'US Treasury, or FRED series DGS10', staleDays: 7, live: { provider: 'fred', id: 'DGS10', scale: 0.01 } },
  { key: 'usd_index', label: 'US dollar index, broad trade weighted', group: 'Global', fmt: 'num2', unit: 'index', where: 'Federal Reserve broad dollar index on FRED, series DTWEXBGS. This is not the ICE DXY.', staleDays: 7, live: { provider: 'fred', id: 'DTWEXBGS', scale: 1 } },
  { key: 'brent', label: 'Brent crude oil', group: 'Global', fmt: 'num2', unit: 'USD per barrel', where: 'ICE Brent, or FRED series DCOILBRENTEU', staleDays: 7, live: { provider: 'fred', id: 'DCOILBRENTEU', scale: 1 } },
  { key: 'gold', label: 'Gold', group: 'Global', fmt: 'num2', unit: 'USD per ounce', where: 'Any commodity quote you trust', staleDays: 14 },
  { key: 'wheat', label: 'Wheat', group: 'Global', fmt: 'num2', unit: 'USD per tonne', where: 'Any commodity quote you trust', staleDays: 30 },
];

export const INDICATOR_BY_KEY: Record<string, IndicatorDef> = Object.fromEntries(INDICATORS.map((d) => [d.key, d]));

/* --------------------------------- state --------------------------------- */

export interface ManualEntry {
  value: number | null;
  /** Date the number applies to, YYYY-MM-DD. */
  asOf: string;
  source: string;
}

export interface LiveEntry {
  value: number;
  asOf: string;
  source: string;
  /** When the app fetched it, ISO timestamp. */
  fetchedAt: string;
}

export interface MacroEntry {
  manual?: ManualEntry;
  live?: LiveEntry;
}

/** Everything the analyst or the fetch has put in. Only indicators with something in them appear. */
export type MacroState = Record<string, MacroEntry>;

export type MacroMode = 'manual' | 'live' | 'none';

export interface Effective {
  key: string;
  value: number | null;
  mode: MacroMode;
  asOf: string;
  source: string;
  /** A manual value needs both a source and a date. Live values always have both. */
  complete: boolean;
  stale: boolean;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Whole days from asOf to today (both YYYY-MM-DD). Null when asOf is not a date. */
export function ageDays(asOf: string, today: string): number | null {
  if (!isIsoDate(asOf) || !isIsoDate(today)) return null;
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${asOf}T00:00:00Z`)) / 86_400_000);
}

export function todayIso(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The value in use for one indicator. A manual number always beats a live one. */
export function effective(def: IndicatorDef, entry: MacroEntry | undefined, today: string): Effective {
  const m = entry?.manual;
  const l = entry?.live;
  let value: number | null = null;
  let mode: MacroMode = 'none';
  let asOf = '';
  let source = '';
  let complete = false;
  if (m && isNum(m.value)) {
    value = m.value;
    mode = 'manual';
    asOf = m.asOf;
    source = m.source;
    complete = isIsoDate(m.asOf) && m.source.trim().length > 0;
  } else if (l && isNum(l.value)) {
    value = l.value;
    mode = 'live';
    asOf = l.asOf;
    source = l.source;
    complete = true;
  }
  const age = mode === 'none' ? null : ageDays(asOf, today);
  return { key: def.key, value, mode, asOf, source, complete, stale: age !== null && age > def.staleDays };
}

export function allEffective(state: MacroState | undefined, today: string): Effective[] {
  return INDICATORS.map((d) => effective(d, state?.[d.key], today));
}

/** Value in use per indicator key (null when none). This is what the credit module reads. */
export function macroValues(state: MacroState | undefined): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const d of INDICATORS) out[d.key] = effective(d, state?.[d.key], '1970-01-01').value;
  return out;
}

/** Defensive clean-up for stored or restored data. Unknown keys and unusable values are dropped. */
export function sanitizeMacro(raw: unknown): MacroState {
  const out: MacroState = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!INDICATOR_BY_KEY[key] || !v || typeof v !== 'object') continue;
    const o = v as { manual?: unknown; live?: unknown };
    const entry: MacroEntry = {};
    if (o.manual && typeof o.manual === 'object') {
      const m = o.manual as Record<string, unknown>;
      const value = isNum(m.value) ? m.value : null;
      const asOf = typeof m.asOf === 'string' && isIsoDate(m.asOf) ? m.asOf : '';
      const source = typeof m.source === 'string' ? m.source.slice(0, 300) : '';
      if (value !== null || asOf || source) entry.manual = { value, asOf, source };
    }
    if (o.live && typeof o.live === 'object') {
      const l = o.live as Record<string, unknown>;
      if (isNum(l.value) && typeof l.asOf === 'string' && isIsoDate(l.asOf)) {
        entry.live = {
          value: l.value,
          asOf: l.asOf,
          source: typeof l.source === 'string' ? l.source.slice(0, 300) : '',
          fetchedAt: typeof l.fetchedAt === 'string' ? l.fetchedAt.slice(0, 40) : '',
        };
      }
    }
    if (entry.manual || entry.live) out[key] = entry;
  }
  return out;
}

/** Set or clear the manual part of one indicator. Passing null for all three clears it. */
export function setManual(state: MacroState, key: string, patch: Partial<ManualEntry>): MacroState {
  const cur = state[key]?.manual ?? { value: null, asOf: '', source: '' };
  const next: ManualEntry = { ...cur, ...patch };
  const next_state: MacroState = { ...state };
  const keepLive = state[key]?.live;
  if (next.value === null && !next.asOf && !next.source) {
    if (keepLive) next_state[key] = { live: keepLive };
    else delete next_state[key];
  } else {
    next_state[key] = { manual: next, ...(keepLive ? { live: keepLive } : {}) };
  }
  return next_state;
}
