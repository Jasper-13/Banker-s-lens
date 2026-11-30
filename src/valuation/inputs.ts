import { latestIndex } from '../credit/run';
import type { Analysis, Company, ValuationData } from '../engine/types';
import { interpolate, type Curve } from '../fixedincome/curve';
import { ageDays, isIsoDate } from '../macro/indicators';

/**
 * Valuation inputs: what the analyst enters for one company. Stored per company (company.valuation).
 * Amounts are in the company's own currency and unit, the same as its financial statements. Rates are
 * fractions (0.18 means 18%). Nothing is pre-filled: every input starts blank, and a calculation that needs a
 * blank input shows n.m. Keys are permanent: they are saved in backups and in the Code column of the Valuation sheet.
 */
export type VInputKind = 'money' | 'pct' | 'num' | 'score';

export type VInputGroup =
  | 'Market data'
  | 'Forecast: revenue growth'
  | 'Forecast: EBIT margin'
  | 'Forecast: other drivers'
  | 'Discount rate'
  | 'Other claims and assets'
  | 'Governance scores';

export interface VInputDef {
  key: string;
  label: string;
  group: VInputGroup;
  kind: VInputKind;
  min?: number;
  max?: number;
  hint?: string;
}

export const V_GROUPS: VInputGroup[] = ['Market data', 'Forecast: revenue growth', 'Forecast: EBIT margin', 'Forecast: other drivers', 'Discount rate', 'Other claims and assets', 'Governance scores'];

/** Explicit forecast years in the DCF. Fixed: the Excel layout depends on it. */
export const N_PROJ = 5;

/** Governance and management scores, each 1 (weak) to 5 (strong), with guidance for the analyst. */
export const GOV_FACTORS: { label: string; hint: string }[] = [
  { label: 'Board independence and governance record', hint: '1: controlled by one holder with no independent voice or a record of disputes. 5: a majority of independent directors, working committees and a clean record.' },
  { label: 'Audit quality and openness of reporting', hint: '1: qualified opinions, late or thin accounts. 5: a reputable auditor, clean opinions and detailed notes on time.' },
  { label: 'Management record on allocating capital', hint: '1: value-destroying acquisitions or projects, or cash trapped without a reason. 5: a record of returns above the cost of capital and sensible payouts.' },
  { label: 'Treatment of minority shareholders and related party dealings', hint: '1: large unexplained related party transactions or poor payouts. 5: arm length dealings that are disclosed and a steady payout policy.' },
];
export const N_GOV = GOV_FACTORS.length;

const yearsList = Array.from({ length: N_PROJ }, (_, i) => i + 1);

export const V_INPUTS: VInputDef[] = [
  { key: 'price', label: 'Share price', group: 'Market data', kind: 'money', min: 0, hint: 'In the currency of the statements, per share. Type it in with its date. Nothing is fetched.' },
  { key: 'shares', label: 'Shares in issue', group: 'Market data', kind: 'money', min: 0, hint: 'In the same unit as the financial statements. If the statements are in millions, enter millions of shares. Price times shares is then the market value in the same unit.' },

  ...yearsList.map<VInputDef>((t) => ({ key: `g${t}`, label: `Revenue growth, year ${t}`, group: 'Forecast: revenue growth', kind: 'pct', min: -0.9, max: 3, hint: t === 1 ? 'Growth over the latest year with data, in the currency of the statements, so it includes inflation.' : undefined })),
  ...yearsList.map<VInputDef>((t) => ({ key: `m${t}`, label: `EBIT margin, year ${t}`, group: 'Forecast: EBIT margin', kind: 'pct', min: -1, max: 1, hint: t === 1 ? 'Operating profit as a share of revenue, after depreciation.' : undefined })),

  { key: 'tax', label: 'Tax rate on operating profit', group: 'Forecast: other drivers', kind: 'pct', min: 0, max: 1, hint: 'The rate you expect the company to pay on EBIT. Look at the effective rate in the Analysis, and at the current tax law for the company.' },
  { key: 'da_pct', label: 'Depreciation as % of revenue', group: 'Forecast: other drivers', kind: 'pct', min: 0, max: 1 },
  { key: 'capex_pct', label: 'Capital expenditure as % of revenue', group: 'Forecast: other drivers', kind: 'pct', min: 0, max: 1.5, hint: 'For a business that lasts, capex should not stay below depreciation.' },
  { key: 'nwc_pct', label: 'Operating working capital as % of revenue', group: 'Forecast: other drivers', kind: 'pct', min: -1, max: 2, hint: 'Each extra unit of revenue ties up this much working capital.' },
  { key: 'tg', label: 'Terminal growth rate', group: 'Forecast: other drivers', kind: 'pct', min: -0.1, max: 0.3, hint: 'Growth forever after year 5, in the currency of the statements. It must stay below the discount rate.' },

  { key: 'wacc_in', label: 'Discount rate typed in directly (overrides the build-up below)', group: 'Discount rate', kind: 'pct', min: 0, max: 1, hint: 'Leave blank to build the rate from the pieces below.' },
  { key: 'rf', label: 'Risk-free rate', group: 'Discount rate', kind: 'pct', min: -0.05, max: 1, hint: 'Same currency as the cash flows. For naira, the FGN yield for a tenor near the forecast horizon. Use the helper to read it from a curve on the Fixed income tab.' },
  { key: 'erp', label: 'Equity risk premium', group: 'Discount rate', kind: 'pct', min: 0, max: 1, hint: 'The extra return investors want from shares over the risk-free rate.' },
  { key: 'beta', label: 'Beta', group: 'Discount rate', kind: 'num', min: 0, max: 5, hint: 'How strongly the shares move with the market. 1.00 is the market.' },
  { key: 'csp', label: 'Company or country risk premium (blank counts as 0%)', group: 'Discount rate', kind: 'pct', min: 0, max: 1 },
  { key: 'kd', label: 'Pre-tax cost of borrowing', group: 'Discount rate', kind: 'pct', min: 0, max: 1, hint: 'The rate the company would pay on new debt. The Analysis shows an implied rate from its finance costs.' },
  { key: 'wd', label: 'Share of debt in the capital mix', group: 'Discount rate', kind: 'pct', min: 0, max: 1, hint: 'Debt over debt plus equity, ideally at market value.' },

  { key: 'other_claims', label: 'Other claims on the business (blank counts as 0)', group: 'Other claims and assets', kind: 'money', min: 0, hint: 'Deducted from enterprise value: non-controlling interests, pension deficits, leases not already in borrowings.' },
  { key: 'other_assets', label: 'Non-operating assets (blank counts as 0)', group: 'Other claims and assets', kind: 'money', min: 0, hint: 'Added to enterprise value: investments and surplus property that the forecast cash flows do not include.' },

  ...GOV_FACTORS.map<VInputDef>((g, i) => ({ key: `gv${i + 1}`, label: g.label, group: 'Governance scores', kind: 'score', min: 1, max: 5, hint: g.hint })),
];

export const V_BY_KEY: Record<string, VInputDef> = Object.fromEntries(V_INPUTS.map((d) => [d.key, d]));

/** Source and date of the two market inputs. Text, so they live apart from the numbers. */
export const V_TEXT = ['rf_source', 'rf_asof', 'px_source', 'px_asof'] as const;
export type VTextKey = (typeof V_TEXT)[number];
export const V_TEXT_LABEL: Record<VTextKey, string> = {
  rf_source: 'Risk-free rate: source',
  rf_asof: 'Risk-free rate: as-of date (YYYY-MM-DD)',
  px_source: 'Share price: source',
  px_asof: 'Share price: as-of date (YYYY-MM-DD)',
};

/** A market input older than this many days is shown as stale. An illustrative choice, not a rule. */
export const MARKET_STALE_DAYS = 14;

/** Clamp and round an entered value to what the input allows. Returns undefined if unusable. */
export function sanitizeVInput(def: VInputDef, v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  let x = v;
  if (def.kind === 'score') x = Math.round(x);
  if (def.min !== undefined && x < def.min) x = def.min;
  if (def.max !== undefined && x > def.max) x = def.max;
  return x;
}

/** Defensive normaliser for stored or imported data. Unknown keys and bad values are dropped. */
export function sanitizeValuation(raw: unknown): ValuationData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as { v?: unknown; text?: unknown };
  const v: Record<string, number> = {};
  if (o.v && typeof o.v === 'object') {
    for (const [k, val] of Object.entries(o.v as Record<string, unknown>)) {
      const def = V_BY_KEY[k];
      if (!def) continue;
      const clean = sanitizeVInput(def, val);
      if (clean !== undefined) v[k] = clean;
    }
  }
  const text: Record<string, string> = {};
  if (o.text && typeof o.text === 'object') {
    for (const k of V_TEXT) {
      const t = (o.text as Record<string, unknown>)[k];
      if (typeof t !== 'string' || t.trim() === '') continue;
      if (k.endsWith('_asof')) {
        if (isIsoDate(t.trim())) text[k] = t.trim();
      } else text[k] = t.trim().slice(0, 300);
    }
  }
  return Object.keys(v).length || Object.keys(text).length ? { v, text } : undefined;
}

/** Every input as a number or null (blank). */
export function resolveValuation(data: ValuationData | undefined): Record<string, number | null> {
  const clean = sanitizeValuation(data);
  const out: Record<string, number | null> = {};
  for (const d of V_INPUTS) out[d.key] = clean?.v[d.key] ?? null;
  return out;
}

/** Notes on the two market inputs: missing source or date, and age. Shown on the Valuation tab and the Excel sheet. */
export function valuationIssues(data: ValuationData | undefined, today: string): string[] {
  const clean = sanitizeValuation(data);
  const out: string[] = [];
  const check = (what: string, present: boolean, source: string | undefined, asOf: string | undefined) => {
    if (!present) return;
    if (!source || !asOf) out.push(`${what} has no source or no as-of date.`);
    else {
      const age = ageDays(asOf, today);
      if (age !== null && age > MARKET_STALE_DAYS) out.push(`${what} is ${age} days old.`);
    }
  };
  check('The risk-free rate', clean?.v.rf !== undefined, clean?.text.rf_source, clean?.text.rf_asof);
  check('The share price', clean?.v.price !== undefined, clean?.text.px_source, clean?.text.px_asof);
  return out;
}

/** The risk-free rate read from a curve typed on the Fixed income tab, with the source note to store beside it. */
export function rfFromCurve(curve: Curve, years: number): { value: number; source: string; asOf: string } | null {
  const y = interpolate(curve, years);
  if (y === null) return null;
  const bits = [curve.name, curve.source.trim()].filter((x) => x);
  return { value: y, source: `${bits.join(', ')}, read at ${years} years`.slice(0, 300), asOf: curve.asOf };
}

/** What the DCF still needs, in plain words. Empty when everything it needs has been entered. */
export function dcfMissing(inputs: Record<string, number | null>): string[] {
  const need = [...Array.from({ length: N_PROJ }, (_, i) => `g${i + 1}`), ...Array.from({ length: N_PROJ }, (_, i) => `m${i + 1}`), 'tax', 'da_pct', 'capex_pct', 'nwc_pct', 'tg'];
  const out = need.filter((k) => inputs[k] === null).map((k) => V_BY_KEY[k].label);
  if (inputs.wacc_in === null) {
    const miss = ['rf', 'erp', 'beta', 'kd', 'wd'].filter((k) => inputs[k] === null).map((k) => V_BY_KEY[k].label.toLowerCase());
    if (miss.length) out.push(`A discount rate: type one in directly, or enter the ${miss.join(', ')}`);
  }
  return out;
}

/** Last three years: the window for the averages used by the screener. Fewer when the company has fewer. */
export const WINDOW = 3;

export function windowRange(analysis: Analysis): { start: number; end: number } {
  const end = latestIndex(analysis);
  return { start: end < 0 ? 0 : Math.max(0, end - (WINDOW - 1)), end };
}

/**
 * Starting points for the forecast inputs, read from the company's own history. They are NOT forecasts: they
 * hold the recent past flat, so the analyst must review every one. Only what the history can support is returned.
 * Terminal growth, the risk-free rate, the equity risk premium and beta are never suggested.
 */
export function suggestFromHistory(company: Company, analysis: Analysis): Record<string, number> {
  const out: Record<string, number> = {};
  const { start, end } = windowRange(analysis);
  if (end < 0) return out;
  const metric = (key: string, yi: number): number | null => analysis.metrics[key]?.[yi] ?? null;
  const put = (key: string, value: number | null) => {
    if (value === null || !Number.isFinite(value)) return;
    const def = V_BY_KEY[key];
    const clean = sanitizeVInput(def, value);
    if (clean !== undefined) out[key] = clean;
  };

  const growth: number[] = [];
  for (let i = start; i <= end; i++) {
    const g = metric('revenue_growth', i);
    if (g !== null) growth.push(g);
  }
  if (growth.length) {
    const avg = growth.reduce((a, b) => a + b, 0) / growth.length;
    for (let t = 1; t <= N_PROJ; t++) put(`g${t}`, avg);
  }
  const margin = metric('ebit_margin', end);
  if (margin !== null) for (let t = 1; t <= N_PROJ; t++) put(`m${t}`, margin);

  const tax = metric('effective_tax', end);
  if (tax !== null && tax >= 0 && tax <= 0.6) put('tax', tax);
  put('da_pct', metric('da_pct_rev', end));
  put('capex_pct', metric('capex_pct_rev', end));
  put('nwc_pct', metric('nwc_pct_rev', end));
  const kd = metric('implied_kd', end);
  if (kd !== null && kd > 0 && kd <= 1) put('kd', kd);

  const debt = metric('total_debt', end);
  const equity = company.data[String(analysis.years[end])]?.equity ?? 0;
  const price = company.valuation?.v.price;
  const shares = company.valuation?.v.shares;
  const mkt = typeof price === 'number' && typeof shares === 'number' && price * shares > 0 ? price * shares : null;
  if (debt !== null && debt >= 0) {
    const base = mkt ?? (equity > 0 ? equity : null);
    if (base !== null && debt + base > 0) put('wd', debt / (debt + base));
  }
  return out;
}
