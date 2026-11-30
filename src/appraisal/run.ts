import { fmtMoney } from '../engine/format';
import type { AppraisalData } from '../engine/types';
import { ageDays, INDICATOR_BY_KEY, type Effective } from '../macro/indicators';
import { N_PROJ } from '../valuation/inputs';
import { BILL_TENORS, runBill, validateBill, type BillBasis, type BillInputs, type BillResult, type BillTenor } from './bills';
import { DEFAULT_HORIZON, DEFAULT_TENOR, H_SRC_KE, H_SRC_WACC, MAX_FLOW, resolveAppraisal, sanitizeAppraisal } from './inputs';
import { inflowCushion, irr, mirr, npv, payback, profitabilityIndex, requiredFinalFlow, signChanges, wealthAtEnd, type IrrResult } from './metrics';

export type RateMode = 'typed' | 'macro' | 'none';

export interface BillSetup {
  rate: number | null;
  basis: BillBasis;
  tenor: BillTenor;
  mode: RateMode;
  source: string;
  asOf: string;
  /** True when no amount was typed and the table shows the value of 100. */
  perHundred: boolean;
  /** The table over the years in the cash flow table. Null until a rate is available. */
  result: BillResult | null;
  error: string | null;
  inputs: BillInputs | null;
}

export interface ProfileRow {
  rate: number;
  npv: number;
}

export interface AppraisalResult {
  horizon: number;
  /** Cash flow for years 0 to horizon, with blanks as zero. */
  flows: number[];
  hasFlows: boolean;
  bill: BillSetup;
  /** After-tax compound annual return of rolling Treasury bills over the horizon. */
  benchmark: number | null;
  benchmarkReal: number | null;
  hurdle: number | null;
  hurdleFrom: 'typed' | 'bills' | 'wacc' | 'ke' | 'none';
  npvHurdle: number | null;
  npvBills: number | null;
  irr: IrrResult | null;
  /** IRR after inflation, only when one IRR exists and inflation was entered. */
  irrReal: number | null;
  /** IRR less the benchmark, in fraction points. */
  spread: number | null;
  /** IRR less the required return, in fraction points. */
  spreadHurdle: number | null;
  mirr: number | null;
  payback: number | null;
  paybackDiscounted: number | null;
  pi: number | null;
  cushion: number | null;
  requiredFinal: number | null;
  finalFlow: number;
  /** Money out and money back, each carried to the last year at the Treasury bill return. */
  wealth: { out: number; back: number } | null;
  signChanges: number;
  profile: ProfileRow[];
  /** Things the reader must know before relying on the numbers. */
  issues: string[];
  /** The part of the issues that is about the Treasury bill rate itself: its source, date, age and tenor. */
  rateIssues: string[];
  /** Plain-language findings. No recommendation: the decision is the analyst's. */
  lines: string[];
}

/** The rates on the Valuation tab that can serve as the required return. */
export interface AppraisalContext {
  wacc: number | null;
  ke: number | null;
}

const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

function toBasis(code: number | null): BillBasis {
  return code === 1 ? 'yield' : 'discount';
}

/** Flows for the DCF firm view: money paid is the enterprise value at market, then the free cash flows, then the terminal value. */
export function flowsFromDcf(values: Record<string, number | null>): { flows: Record<string, number>; missing: string[] } {
  const flows: Record<string, number> = {};
  const missing: string[] = [];
  const ev = values.ev_mkt;
  if (typeof ev === 'number' && Number.isFinite(ev) && ev > 0) flows['0'] = -ev;
  else missing.push('enterprise value at market (needs a share price and shares on the Valuation tab)');
  for (let t = 1; t <= N_PROJ; t++) {
    const f = values[`fcff_${t}`];
    if (typeof f === 'number' && Number.isFinite(f) && Math.abs(f) <= MAX_FLOW) flows[String(t)] = f;
    else missing.push(`free cash flow, year ${t}`);
  }
  const tv = values.tv;
  if (typeof tv === 'number' && Number.isFinite(tv) && Math.abs(tv) <= MAX_FLOW) flows[String(N_PROJ)] = (flows[String(N_PROJ)] ?? 0) + tv;
  else missing.push('terminal value');
  return { flows, missing };
}

/**
 * Work out the Treasury bill benchmark and the appraisal of the cash flows for one company.
 * macro is the effective 364-day Treasury bill yield from the Macro tab, if any.
 * ctx holds the discount rate and cost of equity from the Valuation tab, used only when the required return is set to come from there.
 * Pure and deterministic.
 */
export function runAppraisal(data: AppraisalData | undefined, macro: Effective | null, today: string, ctx?: AppraisalContext | null): AppraisalResult {
  const clean = sanitizeAppraisal(data);
  const inp = resolveAppraisal(clean);
  const horizon = inp.horizon ?? DEFAULT_HORIZON;
  const issues: string[] = [];
  const rateIssues: string[] = [];
  const rateIssue = (m: string) => {
    issues.push(m);
    rateIssues.push(m);
  };

  const flows: number[] = [];
  for (let t = 0; t <= horizon; t++) flows.push(clean?.flows[String(t)] ?? 0);
  const beyond = Object.keys(clean?.flows ?? {}).filter((k) => Number(k) > horizon);
  if (beyond.length) issues.push(`Cash flows entered for years after year ${horizon} are ignored. Raise the years in the table to include them.`);
  const hasFlows = flows.some((f) => f !== 0);

  // The Treasury bill rate: typed first, then the Macro tab.
  const typedRate = inp.b_rate;
  let mode: RateMode = 'none';
  let rate: number | null = null;
  let source = '';
  let asOf = '';
  if (typedRate !== null) {
    mode = 'typed';
    rate = typedRate;
    source = clean?.text.b_source ?? '';
    asOf = clean?.text.b_asof ?? '';
    if (!source || !asOf) rateIssue('The typed Treasury bill rate has no source or no as-of date.');
  } else if (macro && macro.mode !== 'none' && macro.value !== null) {
    mode = 'macro';
    rate = macro.value;
    source = macro.source;
    asOf = macro.asOf;
    if (!macro.complete) rateIssue('The 364-day Treasury bill yield on the Macro tab has no source or no as-of date.');
    if (typeof inp.b_tenor === 'number' && inp.b_tenor !== 364) rateIssue('The Macro tab holds a 364-day yield. It is used here for a different tenor, so type your own rate for that tenor.');
  }
  if (mode !== 'none') {
    const age = ageDays(asOf, today);
    const limit = INDICATOR_BY_KEY.tbill_364?.staleDays ?? 21;
    if (age !== null && age > limit) rateIssue(`The Treasury bill rate is ${age} days old. Update it from the latest auction.`);
  }
  const basis: BillBasis = mode === 'macro' ? 'yield' : toBasis(inp.b_basis);
  const tenor = (BILL_TENORS as readonly number[]).includes(inp.b_tenor ?? -1) ? (inp.b_tenor as BillTenor) : DEFAULT_TENOR;
  const perHundred = inp.b_amount === null;

  const bill: BillSetup = { rate, basis, tenor, mode, source, asOf, perHundred, result: null, error: null, inputs: null };
  if (rate !== null) {
    const bi: BillInputs = {
      amount: inp.b_amount ?? 100,
      years: horizon,
      tenor,
      rate,
      basis,
      drift: inp.b_drift ?? 0,
      tax: inp.b_tax ?? 0,
      inflation: inp.b_infl ?? 0,
    };
    const err = validateBill(bi);
    bill.inputs = bi;
    if (err) bill.error = err;
    else bill.result = runBill(bi);
  }
  if (bill.result) {
    if (inp.b_tax === null) issues.push('No tax rate was entered for Treasury bill interest, so the Treasury bill return is before tax.');
    if (inp.b_infl === null) issues.push('No inflation rate was entered, so real figures equal nominal ones.');
  }

  const benchmark = bill.result ? bill.result.cagr : null;
  const benchmarkReal = bill.result ? bill.result.realCagr : null;
  const premium = inp.premium ?? 0;
  let hurdle: number | null;
  let hurdleFrom: AppraisalResult['hurdleFrom'];
  if (inp.h_src === H_SRC_WACC || inp.h_src === H_SRC_KE) {
    // The required return is taken from the Valuation tab.
    const fromWacc = inp.h_src === H_SRC_WACC;
    const r = (fromWacc ? ctx?.wacc : ctx?.ke) ?? null;
    if (r !== null && Number.isFinite(r) && r > -1) {
      hurdle = r;
      hurdleFrom = fromWacc ? 'wacc' : 'ke';
    } else {
      hurdle = null;
      hurdleFrom = 'none';
      issues.push(`The ${fromWacc ? 'discount rate' : 'cost of equity'} on the Valuation tab is not available yet, so there is no required return. Set it on the Valuation tab, or change where the required return comes from.`);
    }
    if (inp.hurdle !== null) issues.push('A required return was typed in, but it is not used while the required return is taken from the Valuation tab.');
  } else {
    hurdle = inp.hurdle !== null ? inp.hurdle : benchmark !== null ? benchmark + premium : null;
    hurdleFrom = inp.hurdle !== null ? 'typed' : benchmark !== null ? 'bills' : 'none';
    if (hasFlows && hurdle === null) issues.push('Enter a Treasury bill rate or a required return to test the cash flows against.');
  }

  const out: AppraisalResult = {
    horizon,
    flows,
    hasFlows,
    bill,
    benchmark,
    benchmarkReal,
    hurdle,
    hurdleFrom,
    npvHurdle: null,
    npvBills: null,
    irr: null,
    irrReal: null,
    spread: null,
    spreadHurdle: null,
    mirr: null,
    payback: null,
    paybackDiscounted: null,
    pi: null,
    cushion: null,
    requiredFinal: null,
    finalFlow: flows[flows.length - 1],
    wealth: null,
    signChanges: signChanges(flows),
    profile: [],
    issues,
    rateIssues,
    lines: [],
  };
  if (!hasFlows) return out;

  if (!flows.some((f) => f < 0)) issues.push('There is no cash outflow, so IRR, MIRR and payback cannot be worked out.');
  else if (!flows.some((f) => f > 0)) issues.push('There is no cash inflow, so the business never returns anything.');
  if (flows[0] >= 0 && flows.some((f) => f < 0)) issues.push('Year 0 is not an outflow. Normally the money put in is entered as a negative number in year 0.');

  out.irr = irr(flows);
  if (out.irr.value !== null && inp.b_infl !== null) out.irrReal = (1 + out.irr.value) / (1 + inp.b_infl) - 1;
  out.payback = payback(flows);
  if (hurdle !== null) {
    out.npvHurdle = npv(hurdle, flows);
    out.pi = profitabilityIndex(hurdle, flows);
    out.paybackDiscounted = payback(flows, hurdle);
    if (out.irr.value !== null) out.spreadHurdle = out.irr.value - hurdle;
    const base = hurdle;
    out.profile = [-0.1, -0.05, 0, 0.05, 0.1].map((d) => base + d).filter((r) => r >= 0).map((r) => ({ rate: r, npv: npv(r, flows) }));
  }
  const fin = inp.fin ?? hurdle;
  const reinv = inp.reinv ?? benchmark;
  if (fin !== null && reinv !== null) out.mirr = mirr(flows, fin, reinv);
  if (benchmark !== null) {
    out.npvBills = npv(benchmark, flows);
    out.cushion = inflowCushion(benchmark, flows);
    out.requiredFinal = requiredFinalFlow(benchmark, flows);
    out.wealth = wealthAtEnd(benchmark, flows);
    if (out.irr.value !== null) out.spread = out.irr.value - benchmark;
  }
  if (out.irr.value === null && out.irr.roots.length > 1) issues.push(out.irr.reason + ` The rates are ${out.irr.roots.map((r) => pct(r)).join(', ')}.`);
  else if (out.irr.value === null && out.irr.reason && flows.some((f) => f < 0) && flows.some((f) => f > 0)) issues.push(out.irr.reason);

  // Findings. They describe the numbers and never tell the reader what to do.
  const L = out.lines;
  if (benchmark !== null && out.npvBills !== null) {
    if (out.npvBills > 0) L.push(`At the Treasury bill return of ${pct(benchmark)} a year after tax, these cash flows are worth ${fmtMoney(out.npvBills, 0)} more today than the same money in bills.`);
    else if (out.npvBills < 0) L.push(`At the Treasury bill return of ${pct(benchmark)} a year after tax, these cash flows are worth ${fmtMoney(-out.npvBills, 0)} less today than the same money in bills.`);
    else L.push(`These cash flows are worth the same as the money in Treasury bills at ${pct(benchmark)} a year.`);
    if (out.irr.value !== null) L.push(`The IRR is ${pct(out.irr.value)} against ${pct(benchmark)} for bills, a gap of ${out.spread! >= 0 ? '+' : '-'}${(Math.abs(out.spread!) * 100).toFixed(1)} points. Treasury bills carry almost no credit risk, so the business must beat them by enough to pay for its risk.`);
    if (out.cushion !== null) L.push(out.cushion > 0 ? `Every inflow could fall by ${pct(out.cushion, 0)} before the business only matches Treasury bills.` : `Every inflow would have to rise by ${pct(-out.cushion, 0)} for the business to match Treasury bills.`);
  }
  if (hurdle !== null && out.npvHurdle !== null) {
    const from =
      hurdleFrom === 'bills' ? ' (the Treasury bill return' + (premium ? ` plus ${pct(premium)} for risk` : ', with no premium') + ')' :
      hurdleFrom === 'wacc' ? ' (the discount rate on the Valuation tab)' :
      hurdleFrom === 'ke' ? ' (the cost of equity on the Valuation tab)' : '';
    L.push(`At the required return of ${pct(hurdle)}${from} the NPV is ${out.npvHurdle < 0 ? '-' : ''}${fmtMoney(Math.abs(out.npvHurdle), 0)}.`);
  }
  return out;
}
