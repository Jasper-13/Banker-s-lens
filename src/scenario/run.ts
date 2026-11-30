import { analyze } from '../engine/analyze';
import { annualised } from '../engine/company';
import type { Analysis, Company } from '../engine/types';
import { FIELD_BY_KEY } from '../engine/fields';
import { evaluate, type Env } from '../credit/calc';
import { SHOCK_KEYS, resolveParams, type ParamOverrides, type ScenarioCol } from '../credit/params';
import { latestIndex, runCredit, type CreditResult } from '../credit/run';
import { macroValues, type MacroState } from '../macro/indicators';
import { STRESS, STRESSED_FIELDS, NI_REPORTED } from './defs';
import { resolveExposure } from './exposure';

export interface ScenarioDef {
  id: ScenarioCol;
  label: string;
}

/** The three scenarios. Their shocks live in the scn parameter table, one column each. */
export const SCENARIOS: ScenarioDef[] = [
  { id: 'base', label: 'Base' },
  { id: 'down', label: 'Downside' },
  { id: 'up', label: 'Upside' },
];

export interface ScenarioRun {
  id: ScenarioCol;
  label: string;
  /** Shock values used, by shock key. */
  shocks: Record<string, number>;
  /** Value of every stress calc (null is n.m.). */
  values: Record<string, number | null>;
  /** The company with its latest year replaced by the stressed figures. Equals the original when there is no data. */
  stressed: Company;
  analysis: Analysis;
  credit: CreditResult;
  /** Latest year index with data, or -1. */
  yearIndex: number;
}

/** Shock values of one scenario column, from the resolved parameters. */
export function shocksFor(params: Record<string, number>, col: ScenarioCol): Record<string, number> {
  const out: Record<string, number> = {};
  SHOCK_KEYS.forEach((k, i) => (out[k] = params[`scn.${i + 1}.${col}`]));
  return out;
}

/** Evaluate every stress calc for one scenario against the latest year of the company. */
export function runStressCalcs(company: Company, analysis: Analysis, params: Record<string, number>, col: ScenarioCol): Record<string, number | null> {
  company = annualised(company);
  const yi = latestIndex(analysis);
  const year = yi >= 0 ? analysis.years[yi] : null;
  const shocks = shocksFor(params, col);
  const exposure = resolveExposure(company);
  const values: Record<string, number | null> = {};
  const env: Env = {
    ref(name) {
      const dot = name.indexOf('.');
      const ns = name.slice(0, dot);
      const key = name.slice(dot + 1);
      switch (ns) {
        case 's':
          if (!(key in shocks)) throw new Error(`Unknown shock ${key}`);
          return shocks[key];
        case 'e':
          if (!(key in exposure)) throw new Error(`Unknown exposure ${key}`);
          return exposure[key];
        case 'f':
          if (!FIELD_BY_KEY[key]) throw new Error(`Unknown field ${key}`);
          return year === null ? null : (company.data[String(year)]?.[key] ?? 0);
        case 'p':
          if (!(key in params)) throw new Error(`Unknown parameter ${key}`);
          return params[key];
        case 'c':
          if (!(key in values)) throw new Error(`Stress calc ${key} used before it is defined`);
          return values[key];
        default:
          throw new Error(`Bad reference ${name}`);
      }
    },
    tbl() {
      throw new Error('Stress calcs do not use tables');
    },
  };
  for (const d of STRESS) values[d.key] = evaluate(d.expr, env);
  return values;
}

/** The company with its latest year with data replaced by the stressed figures. */
export function stressCompany(company: Company, analysis: Analysis, values: Record<string, number | null>): Company {
  company = annualised(company);
  const yi = latestIndex(analysis);
  if (yi < 0) return company;
  const year = String(analysis.years[yi]);
  const row: Record<string, number> = { ...(company.data[year] ?? {}) };
  for (const { field, calc } of STRESSED_FIELDS) {
    const v = values[calc];
    if (v !== null && v !== undefined) row[field] = v;
  }
  const rep = company.data[year]?.[NI_REPORTED];
  if (typeof rep === 'number' && values.ni_delta !== null && values.ni_delta !== undefined) row[NI_REPORTED] = rep + values.ni_delta;
  return { ...company, data: { ...company.data, [year]: row } };
}

export function runScenario(company: Company, analysis: Analysis, overrides: ParamOverrides, macro: MacroState, def: ScenarioDef): ScenarioRun {
  const params = resolveParams(overrides);
  const values = runStressCalcs(company, analysis, params, def.id);
  const stressed = stressCompany(company, analysis, values);
  const stressedAnalysis = analyze(stressed);
  const creditOverrides: ParamOverrides = { ...overrides };
  if (values.pd_mult_s !== null) creditOverrides.pd_mult = values.pd_mult_s;
  if (values.cof_shift_s !== null) creditOverrides.cof_shift = values.cof_shift_s;
  const credit = runCredit(stressed, stressedAnalysis, creditOverrides, macroValues(macro));
  return { id: def.id, label: def.label, shocks: shocksFor(params, def.id), values, stressed, analysis: stressedAnalysis, credit, yearIndex: latestIndex(analysis) };
}

export function runScenarios(company: Company, analysis: Analysis, overrides: ParamOverrides, macro: MacroState): ScenarioRun[] {
  return SCENARIOS.map((d) => runScenario(company, analysis, overrides, macro, d));
}
