/**
 * Investment appraisal maths on a list of yearly cash flows. flows[0] is today (normally the money put in, negative),
 * flows[t] is the cash at the end of year t. Pure functions. Rates are fractions per year with annual compounding.
 */

export function npv(rate: number, flows: number[]): number {
  let s = 0;
  for (let t = 0; t < flows.length; t++) s += flows[t] / Math.pow(1 + rate, t);
  return s;
}

/** Number of times the cash flow changes sign, ignoring zeros. More than one means IRR can have several answers. */
export function signChanges(flows: number[]): number {
  let n = 0;
  let prev = 0;
  for (const f of flows) {
    const s = Math.sign(f);
    if (s === 0) continue;
    if (prev !== 0 && s !== prev) n++;
    prev = s;
  }
  return n;
}

export interface IrrResult {
  /** The rate when exactly one rate solves it. Null otherwise. */
  value: number | null;
  /** Every rate found between -99% and 10,000%. */
  roots: number[];
  /** Why there is no single answer, in plain words. Empty when value is set. */
  reason: string;
}

function grid(): number[] {
  const g: number[] = [];
  for (let r = -0.99; r < 2; r += 0.005) g.push(+r.toFixed(4));
  for (let r = 2; r < 10; r += 0.05) g.push(+r.toFixed(4));
  for (let r = 10; r <= 100; r += 1) g.push(r);
  return g;
}
const GRID = grid();

/** Internal rate of return: the rate that makes NPV zero. Finds every sign change on a grid and refines each by bisection. */
export function irr(flows: number[]): IrrResult {
  const hasNeg = flows.some((f) => f < 0);
  const hasPos = flows.some((f) => f > 0);
  if (!hasNeg || !hasPos) return { value: null, roots: [], reason: 'IRR needs at least one cash outflow and one cash inflow.' };
  const roots: number[] = [];
  let prevR = GRID[0];
  let prevV = npv(prevR, flows);
  if (prevV === 0) roots.push(prevR);
  for (let k = 1; k < GRID.length; k++) {
    const r = GRID[k];
    const v = npv(r, flows);
    if (v === 0) roots.push(r);
    else if (prevV !== 0 && Math.sign(prevV) !== Math.sign(v)) {
      let lo = prevR;
      let hi = r;
      let flo = prevV;
      for (let n = 0; n < 200; n++) {
        const mid = (lo + hi) / 2;
        const fm = npv(mid, flows);
        if (fm === 0 || (hi - lo) / 2 < 1e-12) {
          lo = hi = mid;
          break;
        }
        if (Math.sign(fm) === Math.sign(flo)) {
          lo = mid;
          flo = fm;
        } else hi = mid;
      }
      roots.push((lo + hi) / 2);
    }
    prevR = r;
    prevV = v;
  }
  const unique = roots.filter((x, i) => i === 0 || Math.abs(x - roots[i - 1]) > 1e-9);
  if (unique.length === 1) return { value: unique[0], roots: unique, reason: '' };
  if (unique.length === 0) return { value: null, roots: [], reason: 'No rate makes the NPV zero, so there is no IRR for these cash flows.' };
  return { value: null, roots: unique, reason: 'More than one rate makes the NPV zero, so IRR is not reliable here. Use NPV.' };
}

/**
 * Modified IRR. Inflows are compounded to the last year at the reinvestment rate and outflows are discounted to today at the
 * finance rate. Null when there is no outflow, no inflow or only one period.
 */
export function mirr(flows: number[], financeRate: number, reinvestRate: number): number | null {
  const n = flows.length - 1;
  if (n < 1) return null;
  let fvPos = 0;
  let pvNeg = 0;
  for (let t = 0; t <= n; t++) {
    if (flows[t] > 0) fvPos += flows[t] * Math.pow(1 + reinvestRate, n - t);
    else if (flows[t] < 0) pvNeg += -flows[t] / Math.pow(1 + financeRate, t);
  }
  if (fvPos <= 0 || pvNeg <= 0) return null;
  return Math.pow(fvPos / pvNeg, 1 / n) - 1;
}

/** Years until the cumulative cash is back to zero, with a straight line inside the year. Null if it never is. */
export function payback(flows: number[], rate = 0): number | null {
  let cum = 0;
  for (let t = 0; t < flows.length; t++) {
    const pv = flows[t] / Math.pow(1 + rate, t);
    const before = cum;
    cum += pv;
    if (before < 0 && cum >= 0) return t - 1 + -before / pv;
  }
  return null;
}

/** Present value of the inflows over the present value of the outflows. Above 1 means the inflows are worth more. */
export function profitabilityIndex(rate: number, flows: number[]): number | null {
  let pos = 0;
  let neg = 0;
  for (let t = 0; t < flows.length; t++) {
    const pv = flows[t] / Math.pow(1 + rate, t);
    if (pv > 0) pos += pv;
    else neg += -pv;
  }
  return neg > 0 ? pos / neg : null;
}

/** Every inflow and every outflow carried to the last year at one rate. This is the "money out against money back" view. */
export function wealthAtEnd(rate: number, flows: number[]): { out: number; back: number } {
  const n = flows.length - 1;
  let out = 0;
  let back = 0;
  for (let t = 0; t <= n; t++) {
    const fv = flows[t] * Math.pow(1 + rate, n - t);
    if (fv < 0) out += -fv;
    else back += fv;
  }
  return { out, back };
}

/**
 * How far every inflow can fall, as a share, before the NPV at this rate reaches zero. Positive is a cushion.
 * Null when there is no outflow or no inflow at this rate.
 */
export function inflowCushion(rate: number, flows: number[]): number | null {
  const pi = profitabilityIndex(rate, flows);
  return pi === null || pi <= 0 ? null : 1 - 1 / pi;
}

/**
 * The cash flow needed in the last year, with every other year as entered, for the NPV at this rate to be zero.
 * Compare it with the last flow entered.
 */
export function requiredFinalFlow(rate: number, flows: number[]): number | null {
  const n = flows.length - 1;
  if (n < 1) return null;
  const without = flows.map((f, t) => (t === n ? 0 : f));
  return -npv(rate, without) * Math.pow(1 + rate, n);
}
