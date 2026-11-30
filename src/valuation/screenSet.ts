import { collect } from '../credit/calc';
import { V_CALCS, type VCalcDef } from './defs';

/**
 * The part of the calculation list that turns a company's figures into a screen score: the factors, the gates and the
 * score. The Screener workbook writes these as live formulas, one column per company, and takes the figures they start
 * from (the "leaves") as values. Everything else, such as the DCF, stays on each company's own Valuation sheet.
 */
export const SCREEN_GROUP_NAMES = ['Screen factors', 'Screen gates', 'Screen score'];
export const SCREEN_CALCS: VCalcDef[] = V_CALCS.filter((c) => SCREEN_GROUP_NAMES.includes(c.group));
const inSet = new Set(SCREEN_CALCS.map((c) => c.key));

/** Reference names the screen calculations start from, in order of first use. Parameters are not leaves. */
export const SCREEN_LEAVES: string[] = (() => {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of SCREEN_CALCS) {
    for (const name of collect(c.expr).refs) {
      const ns = name.slice(0, name.indexOf('.'));
      const key = name.slice(name.indexOf('.') + 1);
      if (ns === 'p') continue;
      if (ns === 'c' && inSet.has(key)) continue;
      if (!seen.has(name)) {
        seen.add(name);
        out.push(name);
      }
    }
  }
  return out;
})();

export const isScreenCalc = (key: string): boolean => inSet.has(key);
