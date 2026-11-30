import type { Company } from '../engine/types';

/**
 * How exposed one company is to the scenario shocks. Entered by the analyst, stored with the company.
 * Every share is a fraction between 0 and 1 and defaults to 0, so a company with nothing entered feels
 * only the volume, price and local cost shocks. Keys are permanent: they are saved in backups and in
 * the Code column of the Scenarios sheet.
 */
export interface ExposureDef {
  key: string;
  label: string;
  hint: string;
}

export const EXPOSURE_DEFS: ExposureDef[] = [
  { key: 'fx_cost', label: 'Share of cost of sales and operating expenses that moves with the dollar', hint: 'Imported inputs, dollar priced services, foreign currency rents. A weaker naira raises this part one for one.' },
  { key: 'fx_rev', label: 'Share of revenue that moves with the dollar', hint: 'Exports or dollar linked pricing. A weaker naira raises this part one for one.' },
  { key: 'fx_debt', label: 'Share of borrowings in foreign currency', hint: 'A weaker naira raises the naira value of this debt and its interest. The revaluation is booked as a non-cash loss.' },
  { key: 'float', label: 'Share of borrowings on floating interest rates', hint: 'The interest rate shock is applied to this part of the debt only.' },
];

export const EXPOSURE_BY_KEY: Record<string, ExposureDef> = Object.fromEntries(EXPOSURE_DEFS.map((d) => [d.key, d]));

/** Stored per company: only the values the analyst has entered. */
export interface ExposureData {
  v: Record<string, number>;
}

export function sanitizeExposure(raw: unknown): ExposureData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as { v?: unknown };
  const v: Record<string, number> = {};
  if (o.v && typeof o.v === 'object') {
    for (const [k, val] of Object.entries(o.v as Record<string, unknown>)) {
      if (!EXPOSURE_BY_KEY[k] || typeof val !== 'number' || !Number.isFinite(val)) continue;
      v[k] = Math.min(1, Math.max(0, val));
    }
  }
  return Object.keys(v).length ? { v } : undefined;
}

/** Every exposure as a number, zero when not entered. */
export function resolveExposure(company: Pick<Company, 'exposure'>): Record<string, number> {
  const out: Record<string, number> = {};
  const clean = sanitizeExposure(company.exposure);
  for (const d of EXPOSURE_DEFS) out[d.key] = clean?.v[d.key] ?? 0;
  return out;
}
