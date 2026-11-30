import { newId, sanitizeMonths } from '../engine/company';
import { FIELD_BY_KEY } from '../engine/fields';
import type { Company } from '../engine/types';
import { sanitizeCreditData } from '../credit/inputs';
import { sanitizeOverrides, type ParamOverrides } from '../credit/params';
import { sanitizeMacro, type MacroState } from '../macro/indicators';
import { sanitizeFixedIncome, type FixedIncomeState } from '../fixedincome/instrument';
import { sanitizeExposure } from '../scenario/exposure';
import { sanitizeExtraction } from '../extract/sanitize';
import { sanitizeAppraisal } from '../appraisal/inputs';
import { sanitizeMemoLog } from '../memo/changelog';
import { sanitizeMemoNotes } from '../memo/sanitize';
import { sanitizeValuation } from '../valuation/inputs';

/**
 * Version 1 (Phase 1) held companies only. Version 2 (Phase 2) adds credit inputs inside each
 * company and the edited credit parameters. Version 3 (Phase 3) adds the macro indicators and each
 * company scenario exposures. Version 4 (Phase 4) adds the fixed income instruments and curves. Version 5 (Phase 5) adds each
 * company valuation inputs (they sit inside the company record). Phase 6 adds the memo notes and any figures waiting from a PDF, and Phase 7 adds the appraisal inputs. All of these sit inside the company record, so the version stays 5. Older files still load.
 */
export interface Backup {
  app: 'bankerlens';
  version: 1 | 2 | 3 | 4 | 5;
  exportedAt: string;
  companies: Company[];
  creditParams?: ParamOverrides;
  macro?: MacroState;
  fixedIncome?: FixedIncomeState;
}

export function makeBackup(companies: Company[], creditParams: ParamOverrides = {}, macro: MacroState = {}, fixedIncome?: FixedIncomeState): string {
  const b: Backup = { app: 'bankerlens', version: 5, exportedAt: new Date().toISOString(), companies, creditParams, macro };
  if (fixedIncome) b.fixedIncome = fixedIncome;
  return JSON.stringify(b, null, 2);
}

/**
 * Defensive normaliser: accepts anything, returns a clean Company or throws.
 * Used for backup restore and for reading localStorage, so corrupt data can
 * never crash the app.
 */
export function normalizeCompany(raw: unknown): Company {
  if (!raw || typeof raw !== 'object') throw new Error('Company record is not an object.');
  const o = raw as Record<string, unknown>;
  const years = Array.isArray(o.years) ? o.years.filter((y): y is number => Number.isInteger(y)) : [];
  if (years.length === 0) throw new Error('Company has no years.');
  years.sort((a, b) => a - b);
  for (let i = 1; i < years.length; i++) {
    if (years[i] !== years[i - 1] + 1) throw new Error('Company years are not consecutive.');
  }
  const rawData = (o.data && typeof o.data === 'object' ? o.data : {}) as Record<string, unknown>;
  const data: Record<string, Record<string, number>> = {};
  for (const y of years) {
    const row: Record<string, number> = {};
    const src = rawData[String(y)];
    if (src && typeof src === 'object') {
      for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
        if (FIELD_BY_KEY[k] && typeof v === 'number' && Number.isFinite(v)) row[k] = v;
      }
    }
    data[String(y)] = row;
  }
  const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
  const company: Company = {
    id: str(o.id, '') || newId(),
    name: str(o.name, 'Untitled company'),
    sector: str(o.sector, ''),
    currency: str(o.currency, 'NGN'),
    unit: str(o.unit, 'millions'),
    notes: str(o.notes, ''),
    years,
    data,
  };
  const months = sanitizeMonths(o.months, years);
  if (months) company.months = months;
  const credit = sanitizeCreditData(o.credit);
  if (credit) company.credit = credit;
  const exposure = sanitizeExposure(o.exposure);
  if (exposure) company.exposure = exposure;
  const valuation = sanitizeValuation(o.valuation);
  if (valuation) company.valuation = valuation;
  const appraisal = sanitizeAppraisal(o.appraisal);
  if (appraisal) company.appraisal = appraisal;
  const memo = sanitizeMemoNotes(o.memo);
  if (memo) company.memo = memo;
  const memoLog = sanitizeMemoLog(o.memoLog);
  if (memoLog) company.memoLog = memoLog;
  const extraction = sanitizeExtraction(o.extraction);
  if (extraction) company.extraction = extraction;
  return company;
}

export function parseBackupFull(text: string): { companies: Company[]; creditParams: ParamOverrides | null; macro: MacroState | null; fixedIncome: FixedIncomeState | null } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  const o = parsed as Partial<Backup> | null;
  if (!o || o.app !== 'bankerlens' || !Array.isArray(o.companies)) throw new Error('That file is not a BankerLens backup.');
  return {
    companies: o.companies.map(normalizeCompany),
    creditParams: o.creditParams && typeof o.creditParams === 'object' ? sanitizeOverrides(o.creditParams) : null,
    macro: o.macro && typeof o.macro === 'object' ? sanitizeMacro(o.macro) : null,
    fixedIncome: o.fixedIncome && typeof o.fixedIncome === 'object' ? sanitizeFixedIncome(o.fixedIncome) : null,
  };
}

export function parseBackup(text: string): Company[] {
  return parseBackupFull(text).companies;
}
