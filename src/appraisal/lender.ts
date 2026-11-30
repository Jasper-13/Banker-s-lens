import type { AppraisalResult, RateMode } from './run';

/** Figures from the credit pricing, passed in as they are. Nothing here changes the pricing. */
export interface LenderInput {
  proposedRate: number | null;
  minRate: number | null;
  expectedLoss: number | null;
  costOfFunds: number | null;
}

export interface LenderView {
  /** True when a Treasury bill yield is available to compare with. */
  available: boolean;
  /** Effective annual yield of the first bill, before tax. */
  billYield: number | null;
  mode: RateMode;
  source: string;
  asOf: string;
  proposedRate: number | null;
  minRate: number | null;
  expectedLoss: number | null;
  costOfFunds: number | null;
  /** Proposed rate less the bill yield. */
  overBills: number | null;
  /** Proposed rate less expected loss, less the bill yield. */
  afterLoss: number | null;
  /** Minimum rate less the bill yield. */
  minOverBills: number | null;
  /** Plain statements of the gaps. They describe and never advise. */
  lines: string[];
  /** Matters about the bill rate that the reader should know. */
  issues: string[];
}

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;

/** A gap in fractional points as words: "1.25 points above", or "level with" when it rounds to nothing. */
function gap(diff: number): string {
  const pts = Math.abs(diff) * 100;
  if (pts.toFixed(2) === '0.00') return 'level with';
  return `${pts.toFixed(2)} points ${diff > 0 ? 'above' : 'below'}`;
}

/**
 * The lender's view: the credit pricing set beside the Treasury bill yield.
 * Both rates are before tax. The loan rate is an annual rate, as in the pricing, and the bill yield is an effective annual yield.
 */
export function lenderView(inp: LenderInput, ap: AppraisalResult): LenderView {
  const billYield = ap.bill.result ? ap.bill.result.first.effective : null;
  const proposed = inp.proposedRate !== null && inp.proposedRate > 0 ? inp.proposedRate : null;
  const out: LenderView = {
    available: billYield !== null,
    billYield,
    mode: ap.bill.mode,
    source: ap.bill.source,
    asOf: ap.bill.asOf,
    proposedRate: proposed,
    minRate: inp.minRate,
    expectedLoss: inp.expectedLoss,
    costOfFunds: inp.costOfFunds,
    overBills: null,
    afterLoss: null,
    minOverBills: null,
    lines: [],
    issues: [...ap.rateIssues],
  };
  if (ap.bill.error) out.issues.push(ap.bill.error);
  if (billYield === null) return out;

  if (proposed !== null) out.overBills = proposed - billYield;
  if (proposed !== null && inp.expectedLoss !== null) out.afterLoss = proposed - inp.expectedLoss - billYield;
  if (inp.minRate !== null) out.minOverBills = inp.minRate - billYield;

  const L = out.lines;
  if (out.overBills !== null) L.push(`The proposed rate of ${pct(proposed as number)} is ${gap(out.overBills)} the Treasury bill yield of ${pct(billYield)}.`);
  else L.push(`The Treasury bill yield is ${pct(billYield)}. No proposed rate has been entered, so the proposal is not compared with it.`);
  if (out.afterLoss !== null) L.push(`After the expected loss rate of ${pct(inp.expectedLoss as number)} a year, the proposed rate is ${gap(out.afterLoss)} Treasury bills.`);
  if (out.minOverBills !== null) L.push(`The minimum rate to meet the return target is ${pct(inp.minRate as number)}, which is ${gap(out.minOverBills)} the Treasury bill yield.`);
  return out;
}
