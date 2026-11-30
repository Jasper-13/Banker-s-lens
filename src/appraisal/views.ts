import type { ParamOverrides } from '../credit/params';
import type { Analysis, Company } from '../engine/types';
import { N_PROJ } from '../valuation/inputs';
import { runValuation } from '../valuation/run';
import { MAX_YEARS } from './bills';
import { DEFAULT_HORIZON, EXIT_DCF, EXIT_MULTIPLE, EXIT_TYPED, MAX_FLOW } from './inputs';

/**
 * The figures the equity and project views take from the Valuation tab.
 * Index 0 of the two yearly lists is unused so that index t is year t.
 */
export interface ValuationContext {
  wacc: number | null;
  ke: number | null;
  /** Market value of equity: share price times shares. */
  mktCap: number | null;
  fcff: (number | null)[];
  ebitda: (number | null)[];
  /** Terminal value at the end of year 5, not discounted. */
  tv: number | null;
  /** Latest year net debt, other claims and non-operating assets: the bridge from enterprise value to equity value. */
  netDebt: number | null;
  claims: number | null;
  xassets: number | null;
}

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);

export function valuationContext(company: Company, analysis: Analysis, overrides?: ParamOverrides): ValuationContext {
  const r = runValuation(company, analysis, overrides);
  const g = (k: string) => num(r.values[k]);
  const fcff: (number | null)[] = [null];
  const ebitda: (number | null)[] = [null];
  for (let t = 1; t <= N_PROJ; t++) {
    fcff.push(g(`fcff_${t}`));
    ebitda.push(g(`ebitda_${t}`));
  }
  const nd = r.yearIndex >= 0 ? num(analysis.metrics.net_debt?.[r.yearIndex]) : null;
  return {
    wacc: g('wacc'),
    ke: g('ke'),
    mktCap: g('mkt_cap'),
    fcff,
    ebitda,
    tv: g('tv'),
    netDebt: nd,
    claims: g('claims'),
    xassets: g('xassets'),
  };
}

/**
 * Equity value at the end of year n from the DCF: the free cash flows after year n and the terminal value, discounted back to year n,
 * less net debt and other claims plus non-operating assets, held at their latest figures. At n = 0 this is the equity value on the Valuation tab.
 */
export function dcfEquityAt(n: number, ctx: ValuationContext): number | null {
  if (!Number.isInteger(n) || n < 0 || n > N_PROJ) return null;
  const w = ctx.wacc;
  if (w === null || w <= -1 || ctx.tv === null || ctx.netDebt === null || ctx.claims === null || ctx.xassets === null) return null;
  let ev = ctx.tv / Math.pow(1 + w, N_PROJ - n);
  for (let t = n + 1; t <= N_PROJ; t++) {
    const f = ctx.fcff[t];
    if (f === null) return null;
    ev += f / Math.pow(1 + w, t - n);
  }
  return ev - ctx.netDebt - ctx.claims + ctx.xassets;
}

export interface EquityBuild {
  /** Cash flows by year, as stored in the cash flow table. Only what could be worked out is here. */
  flows: Record<string, number>;
  /** The year of sale, or the years in the table when no sale year was typed. */
  horizon: number;
  exitValue: number | null;
  /** What is still needed. The flows above leave these out. */
  missing: string[];
  /** Assumptions the reader should see. */
  notes: string[];
}

/**
 * Cash flows for buying shares: the price paid in year 0, dividends in years 1 to the sale year, and the sale value in the sale year.
 * inp is the resolved appraisal inputs. Nothing is invented: a figure that cannot be worked out is reported as missing.
 */
export function equityBuild(inp: Record<string, number | null>, ctx: ValuationContext): EquityBuild {
  const missing: string[] = [];
  const notes: string[] = [];
  const flows: Record<string, number> = {};
  const n = inp.e_exit_year ?? inp.horizon ?? DEFAULT_HORIZON;

  const price = inp.e_price ?? ctx.mktCap;
  if (price !== null && price > 0 && price <= MAX_FLOW) {
    flows['0'] = -price;
    if (inp.e_price === null) notes.push('The price paid is the market value of equity on the Valuation tab.');
  } else missing.push('the price paid (type it, or enter a share price and shares on the Valuation tab)');

  const d1 = inp.e_div;
  const g = inp.e_div_g ?? 0;
  if (d1 === null) notes.push('No dividend was entered, so no dividends are counted.');
  else
    for (let t = 1; t <= n; t++) {
      const d = d1 * Math.pow(1 + g, t - 1);
      if (Number.isFinite(d) && d <= MAX_FLOW) flows[String(t)] = (flows[String(t)] ?? 0) + d;
    }

  let exitValue: number | null = null;
  const basis = inp.e_exit_basis;
  if (basis === EXIT_TYPED) {
    exitValue = inp.e_exit_value;
    if (exitValue === null) missing.push('the typed sale value');
  } else if (basis === EXIT_MULTIPLE) {
    const mult = inp.e_exit_mult;
    const eb = n <= N_PROJ ? ctx.ebitda[n] : null;
    if (mult === null) missing.push('the exit multiple');
    else if (n > N_PROJ) missing.push(`a sale year of ${N_PROJ} or earlier (the DCF forecasts ${N_PROJ} years)`);
    else if (eb === null || eb <= 0) missing.push(`positive forecast EBITDA for year ${n} (complete the DCF inputs on the Valuation tab)`);
    else if (ctx.netDebt === null || ctx.claims === null || ctx.xassets === null) missing.push('net debt on the Valuation tab');
    else exitValue = mult * eb - ctx.netDebt - ctx.claims + ctx.xassets;
    if (exitValue !== null) notes.push('Net debt, other claims and non-operating assets are held at their latest figures when moving from enterprise value to equity value at the sale.');
  } else if (basis === EXIT_DCF) {
    if (n > N_PROJ) missing.push(`a sale year of ${N_PROJ} or earlier (the DCF forecasts ${N_PROJ} years)`);
    else {
      exitValue = dcfEquityAt(n, ctx);
      if (exitValue === null) missing.push('the DCF value (complete the discount rate, growth and margin inputs on the Valuation tab)');
      else notes.push('The sale value is the DCF equity value at the sale year, with net debt, other claims and non-operating assets held at their latest figures.');
    }
  } else notes.push('No sale value was chosen, so the shares are not sold in the years shown.');

  if (exitValue !== null && (basis === EXIT_MULTIPLE || basis === EXIT_DCF) && inp.e_price !== null && ctx.mktCap !== null && Math.abs(inp.e_price - ctx.mktCap) > 0.01 * ctx.mktCap)
    notes.push('The sale value from the multiple or the DCF is for all of the shares, but the price paid typed in is not the market value of equity. Check that the price, the dividends and the sale value are for the same shares.');

  if (exitValue !== null && Number.isFinite(exitValue) && Math.abs(exitValue) <= MAX_FLOW) flows[String(n)] = (flows[String(n)] ?? 0) + exitValue;
  else exitValue = null;

  if (n > MAX_YEARS) missing.push(`a sale year of ${MAX_YEARS} or earlier`);
  return { flows, horizon: Math.min(n, MAX_YEARS), exitValue, missing, notes };
}
