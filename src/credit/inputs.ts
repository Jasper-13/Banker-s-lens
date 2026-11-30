import type { CreditData } from '../engine/types';

/**
 * Credit inputs: what the analyst enters for one company and one proposed facility.
 * Stored per company (company.credit). Amounts are in the company's own currency and unit,
 * the same as its financial statements. Keys are permanent: they are saved in backups.
 */
export type InputKind = 'money' | 'pct' | 'int' | 'days' | 'code' | 'flag' | 'score';

export type InputGroup = 'Facility' | 'Collateral' | 'Exposure and bank context' | 'Status and overrides' | 'Qualitative scores';

export interface InputDef {
  key: string;
  label: string;
  group: InputGroup;
  kind: InputKind;
  /** null means "optional, blank when not entered". */
  default: number | null;
  min?: number;
  max?: number;
  hint?: string;
  /** For code and flag inputs: where the choice labels come from. */
  choices?: { table: string; base: number } | { list: string[]; base: number };
}

const YESNO = { list: ['No', 'Yes'], base: 0 };

export const INPUT_GROUPS: InputGroup[] = ['Facility', 'Collateral', 'Exposure and bank context', 'Status and overrides', 'Qualitative scores'];

export const INPUT_DEFS: InputDef[] = [
  // Facility
  { key: 'f_type', label: 'Facility type', group: 'Facility', kind: 'code', default: 1, min: 1, max: 5, choices: { table: 'ftypes', base: 1 }, hint: 'Sets the credit conversion factor for any undrawn part.' },
  { key: 'f_amount', label: 'Facility limit (commitment)', group: 'Facility', kind: 'money', default: 0, min: 0, hint: 'Total amount the bank commits to.' },
  { key: 'f_funded', label: 'Funded amount at start (on balance sheet)', group: 'Facility', kind: 'money', default: 0, min: 0, hint: 'The part actually drawn. For a guarantee or bond enter 0 and put the full amount in the limit.' },
  { key: 'f_refinanced', label: 'Of the limit, amount that refinances existing borrowings', group: 'Facility', kind: 'money', default: 0, min: 0, hint: 'Reduces the new debt in the pro-forma tests. Enter 0 for fresh money.' },
  { key: 'f_tenor', label: 'Tenor in whole years (1 to 10)', group: 'Facility', kind: 'int', default: 5, min: 1, max: 10 },
  { key: 'f_amort', label: 'Repayment profile', group: 'Facility', kind: 'code', default: 1, min: 0, max: 1, choices: { list: ['Bullet (repaid at maturity)', 'Amortising (equal principal instalments)'], base: 0 } },
  { key: 'f_rate', label: 'Proposed all-in interest rate', group: 'Facility', kind: 'pct', default: 0, min: 0, max: 1, hint: 'Per year, including margin. Also used to discount recoveries and losses.' },

  // Collateral (four slots)
  ...[1, 2, 3, 4].flatMap<InputDef>((n) => [
    { key: `col${n}_type`, label: `Collateral ${n}: type`, group: 'Collateral', kind: 'code', default: 0, min: 0, max: 7, choices: { table: 'collateral', base: 1 } },
    { key: `col${n}_value`, label: `Collateral ${n}: current market or valuation amount`, group: 'Collateral', kind: 'money', default: 0, min: 0 },
  ]),

  // Exposure and bank context
  { key: 'b_sf', label: "Bank shareholders' funds unimpaired by losses", group: 'Exposure and bank context', kind: 'money', default: 0, min: 0, hint: 'Base for the single obligor limit. Same currency and unit as the financials.' },
  { key: 'b_portfolio', label: 'Bank total loan book, excluding this facility', group: 'Exposure and bank context', kind: 'money', default: 0, min: 0 },
  { key: 'b_existing', label: 'Existing exposure to this obligor and its group', group: 'Exposure and bank context', kind: 'money', default: 0, min: 0, hint: 'CBN basis: funded amounts plus 50% of off-balance sheet items. Excludes this facility.' },
  { key: 'b_sector', label: "Existing exposure to this obligor's sector", group: 'Exposure and bank context', kind: 'money', default: 0, min: 0, hint: 'All sector exposure including this obligor existing exposure, excluding this facility.' },
  { key: 'tin', label: 'Borrower has a valid TIN on file', group: 'Exposure and bank context', kind: 'flag', default: 1, min: 0, max: 1, choices: YESNO, hint: 'CBN does not allow lending to a corporate without a TIN.' },

  // Status and overrides
  { key: 'o_grade', label: 'Internal grade at origination', group: 'Status and overrides', kind: 'int', default: null, min: 1, max: 9, hint: 'Leave blank for a new facility. Used to test for a significant increase in credit risk.' },
  { key: 'dpd', label: 'Days past due today', group: 'Status and overrides', kind: 'days', default: 0, min: 0, max: 5000, hint: 'Age of the oldest unpaid amount.' },
  { key: 'past_due', label: 'Principal currently past due', group: 'Status and overrides', kind: 'money', default: 0, min: 0 },
  { key: 'default_flag', label: 'Treat as defaulted (unlikely to pay)', group: 'Status and overrides', kind: 'flag', default: 0, min: 0, max: 1, choices: YESNO },
  { key: 'override', label: 'Analyst override in grade notches', group: 'Status and overrides', kind: 'int', default: 0, min: -3, max: 3, hint: 'Positive moves the grade worse, negative better. Write the reason in the box below.' },

  // Qualitative
  ...[1, 2, 3, 4, 5, 6, 7, 8].map<InputDef>((n) => ({ key: `q${n}`, label: `Qualitative factor ${n}`, group: 'Qualitative scores', kind: 'score', default: null, min: 1, max: 5 })),
];

export const INPUT_BY_KEY: Record<string, InputDef> = Object.fromEntries(INPUT_DEFS.map((d) => [d.key, d]));

/** Clamp and round an entered value to what the input allows. Returns undefined if unusable. */
export function sanitizeInput(def: InputDef, v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  let x = v;
  if (def.kind === 'int' || def.kind === 'code' || def.kind === 'flag' || def.kind === 'days' || def.kind === 'score') x = Math.round(x);
  if (def.min !== undefined && x < def.min) x = def.min;
  if (def.max !== undefined && x > def.max) x = def.max;
  return x;
}

/** Every input as a number or null, defaults filled in. */
export function resolveInputs(data: CreditData | undefined): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const d of INPUT_DEFS) {
    const raw = data?.v?.[d.key];
    const clean = raw === undefined ? undefined : sanitizeInput(d, raw);
    out[d.key] = clean !== undefined ? clean : d.default;
  }
  return out;
}

/** Defensive normaliser for stored or imported data. Unknown keys and bad values are dropped. */
export function sanitizeCreditData(raw: unknown): CreditData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as { v?: unknown; reason?: unknown };
  const v: Record<string, number> = {};
  if (o.v && typeof o.v === 'object') {
    for (const [k, val] of Object.entries(o.v as Record<string, unknown>)) {
      const def = INPUT_BY_KEY[k];
      if (!def) continue;
      const clean = sanitizeInput(def, val);
      if (clean !== undefined) v[k] = clean;
    }
  }
  return { v, reason: typeof o.reason === 'string' ? o.reason.slice(0, 2000) : '' };
}
