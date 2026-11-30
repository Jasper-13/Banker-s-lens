import { isIsoDate } from '../macro/indicators';
import type { AppraisalData } from '../engine/types';
import { BILL_TENORS, MAX_YEARS, type BillBasis, type BillTenor } from './bills';

export type AKind = 'money' | 'pct' | 'num';

export interface AInputDef {
  key: string;
  label: string;
  group: string;
  kind: AKind;
  min?: number;
  max?: number;
  /** A whole number only. */
  int?: boolean;
  hint?: string;
}

export const DEFAULT_HORIZON = 5;
export const DEFAULT_TENOR: BillTenor = 364;

/** Basis codes stored as numbers. 0 is a discount rate, 1 is a true yield. */
export const BASIS_CODE: Record<BillBasis, number> = { discount: 0, yield: 1 };

/** Where the required return comes from. */
export const H_SRC_TYPED = 0;
export const H_SRC_WACC = 1;
export const H_SRC_KE = 2;

/** How the equity sale value is taken. */
export const EXIT_TYPED = 0;
export const EXIT_MULTIPLE = 1;
export const EXIT_DCF = 2;

export const A_INPUTS: AInputDef[] = [
  { key: 'horizon', label: 'Years in the cash flow table', group: 'Business', kind: 'num', int: true, min: 1, max: MAX_YEARS, hint: `Whole years, 1 to ${MAX_YEARS}. Blank means ${DEFAULT_HORIZON}. The Treasury bill comparison runs over the same years.` },
  { key: 'hurdle', label: 'Required return, typed in', group: 'Business', kind: 'pct', min: 0, max: 2, hint: 'The return you need from the business. Leave blank to use the Treasury bill return plus the premium below.' },
  { key: 'premium', label: 'Premium over Treasury bills for risk', group: 'Business', kind: 'pct', min: 0, max: 2, hint: 'Added to the after-tax Treasury bill return when no required return is typed. Blank counts as 0%, which tests the business against bills alone. The application suggests none.' },
  { key: 'fin', label: 'Borrowing rate for MIRR', group: 'Business', kind: 'pct', min: 0, max: 2, hint: 'Outflows are discounted at this rate for MIRR. Blank uses the required return.' },
  { key: 'reinv', label: 'Reinvestment rate for MIRR', group: 'Business', kind: 'pct', min: 0, max: 2, hint: 'Inflows are assumed reinvested at this rate for MIRR. Blank uses the Treasury bill return, which is what idle cash could earn.' },
  { key: 'h_src', label: 'Required return comes from', group: 'Business', kind: 'num', int: true, min: 0, max: 2, hint: '0 for the rate typed above, or the Treasury bill return plus the premium (blank means this). 1 for the discount rate on the Valuation tab, which suits a project or the whole business. 2 for the cost of equity on the Valuation tab, which suits shares. Choosing 1 or 2 overrides a typed required return.' },
  { key: 'e_price', label: 'Price paid for the shares', group: 'Equity view', kind: 'money', min: 0, hint: 'The total paid in year 0. Blank uses the market value of equity on the Valuation tab (share price times shares).' },
  { key: 'e_div', label: 'Dividend received in year 1', group: 'Equity view', kind: 'money', min: 0, hint: 'The total dividend on the shares held, before any tax on dividends. Blank means no dividends are counted.' },
  { key: 'e_div_g', label: 'Change in the dividend each year', group: 'Equity view', kind: 'pct', min: -1, max: 1, hint: 'For example 5 means each dividend is 5% higher than the one before. Blank means the dividend stays the same.' },
  { key: 'e_exit_year', label: 'Year the shares are sold', group: 'Equity view', kind: 'num', int: true, min: 1, max: MAX_YEARS, hint: `Whole years, 1 to ${MAX_YEARS}. Blank uses the years in the cash flow table.` },
  { key: 'e_exit_basis', label: 'Sale value is taken from', group: 'Equity view', kind: 'num', int: true, min: 0, max: 2, hint: '0 for a value typed below, 1 for an enterprise value to EBITDA multiple on the DCF forecast EBITDA, 2 for the DCF value at that year. Blank means the shares are not sold in the years shown.' },
  { key: 'e_exit_value', label: 'Sale value, typed in', group: 'Equity view', kind: 'money', min: 0, hint: 'The total received for the shares when they are sold. Used when the sale value is taken from a typed value.' },
  { key: 'e_exit_mult', label: 'Exit multiple, enterprise value to EBITDA', group: 'Equity view', kind: 'num', min: 0, max: 1000, hint: 'Applied to the forecast EBITDA of the sale year (years 1 to 5 only). Net debt, other claims and non-operating assets are then taken off at their latest figures.' },
  { key: 'b_amount', label: 'Amount for the Treasury bill table', group: 'Treasury bills', kind: 'money', min: 0, hint: 'Only sets the money values in the table. Blank shows the value of 100.' },
  { key: 'b_rate', label: 'Treasury bill rate, typed in', group: 'Treasury bills', kind: 'pct', min: 0, max: 2, hint: 'From a recent auction. Type it with its source and date below. Blank uses the 364-day yield on the Macro tab, if one is set.' },
  { key: 'b_basis', label: 'The typed rate is a', group: 'Treasury bills', kind: 'num', int: true, min: 0, max: 1, hint: '0 for a discount rate (how auctions usually quote), 1 for a true yield. Blank means discount. A rate taken from the Macro tab is always a yield.' },
  { key: 'b_tenor', label: 'Bill tenor in days', group: 'Treasury bills', kind: 'num', int: true, hint: `${BILL_TENORS.join(', ')}. Blank means ${DEFAULT_TENOR}. The money is rolled into a new bill of this tenor when each one matures.` },
  { key: 'b_drift', label: 'Change in the rate each year', group: 'Treasury bills', kind: 'pct', min: -0.5, max: 0.5, hint: 'For example -1 means the rate is one point lower each year. Blank means the rate stays where it is. The rate never goes below zero.' },
  { key: 'b_tax', label: 'Tax on Treasury bill interest', group: 'Treasury bills', kind: 'pct', min: 0, max: 1, hint: 'Share of the interest paid away. Check the current rules. Blank counts as 0%, so the figures are before tax.' },
  { key: 'b_infl', label: 'Inflation per year', group: 'Treasury bills', kind: 'pct', min: -0.5, max: 2, hint: 'Only used for the real figures. Blank counts as 0%.' },
];
export const A_BY_KEY: Record<string, AInputDef> = Object.fromEntries(A_INPUTS.map((d) => [d.key, d]));

export const A_TEXT = ['b_source', 'b_asof'] as const;
export type ATextKey = (typeof A_TEXT)[number];
export const A_TEXT_LABEL: Record<ATextKey, string> = {
  b_source: 'Source of the typed Treasury bill rate',
  b_asof: 'Date of the typed Treasury bill rate',
};

export const MAX_FLOW = 1e15;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function cleanInput(def: AInputDef, v: unknown): number | undefined {
  if (!isNum(v)) return undefined;
  if (def.key === 'b_tenor') return (BILL_TENORS as readonly number[]).includes(v) ? v : undefined;
  if (def.int && !Number.isInteger(v)) return undefined;
  if (def.min !== undefined && v < def.min) return undefined;
  if (def.max !== undefined && v > def.max) return undefined;
  if (def.kind === 'money' && v > MAX_FLOW) return undefined;
  return v;
}

/** Defensive clean-up for stored or restored data. Anything unusable is dropped. */
export function sanitizeAppraisal(raw: unknown): AppraisalData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as { v?: unknown; flows?: unknown; text?: unknown };
  const v: Record<string, number> = {};
  if (o.v && typeof o.v === 'object') {
    for (const [k, val] of Object.entries(o.v as Record<string, unknown>)) {
      const def = A_BY_KEY[k];
      if (!def) continue;
      const c = cleanInput(def, val);
      if (c !== undefined) v[k] = c;
    }
  }
  const flows: Record<string, number> = {};
  if (o.flows && typeof o.flows === 'object') {
    for (const [k, val] of Object.entries(o.flows as Record<string, unknown>)) {
      const t = Number(k);
      if (!Number.isInteger(t) || t < 0 || t > MAX_YEARS || String(t) !== k) continue;
      if (isNum(val) && Math.abs(val) <= MAX_FLOW) flows[k] = val;
    }
  }
  const text: Record<string, string> = {};
  if (o.text && typeof o.text === 'object') {
    for (const k of A_TEXT) {
      const t = (o.text as Record<string, unknown>)[k];
      if (typeof t !== 'string' || t.trim() === '') continue;
      if (k === 'b_asof') {
        if (isIsoDate(t.trim())) text[k] = t.trim();
      } else text[k] = t.trim().slice(0, 300);
    }
  }
  return Object.keys(v).length || Object.keys(flows).length || Object.keys(text).length ? { v, flows, text } : undefined;
}

/** Every input as a number or null (blank). */
export function resolveAppraisal(data: AppraisalData | undefined): Record<string, number | null> {
  const clean = sanitizeAppraisal(data);
  const out: Record<string, number | null> = {};
  for (const d of A_INPUTS) out[d.key] = clean?.v[d.key] ?? null;
  return out;
}
