import { toText } from '../credit/calc';
import { tableText } from '../credit/describe';
import { LEAF_BY_ID } from '../credit/params';
import { FIELD_BY_KEY } from '../engine/fields';
import { METRIC_BY_KEY } from '../engine/metrics';
import { V_CALC_BY_KEY, type VCalcDef } from './defs';
import { V_BY_KEY } from './inputs';

/** Plain words for any reference name used by the valuation calculations. */
export function vRefLabel(name: string): string {
  const dot = name.indexOf('.');
  const ns = name.slice(0, dot);
  const key = name.slice(dot + 1);
  switch (ns) {
    case 'vi':
      return V_BY_KEY[key]?.label ?? key;
    case 'p':
      return LEAF_BY_ID[key]?.label ?? key;
    case 'm':
      return `${METRIC_BY_KEY[key]?.label ?? key} (latest year)`;
    case 'mp':
      return `${METRIC_BY_KEY[key]?.label ?? key} (prior year)`;
    case 'f':
      return `${FIELD_BY_KEY[key]?.label ?? key} (latest year)`;
    case 'a': {
      const d = key.indexOf('.');
      const stat = key.slice(0, d);
      const label = METRIC_BY_KEY[key.slice(d + 1)]?.label ?? key;
      if (stat === 'avg') return `${label} (average of the last three years)`;
      if (stat === 'min') return `${label} (lowest of the last three years)`;
      if (stat === 'pos') return `${label} (years above zero, of the last three)`;
      return `${label} (years with a figure, of the last three)`;
    }
    case 'c':
      return V_CALC_BY_KEY[key]?.label ?? key;
    case 'x':
      return key === 'nyears' ? 'Years with financial data' : 'Company has financial data';
    default:
      return name;
  }
}

export function vFormulaText(c: VCalcDef): string {
  return toText(c.expr, vRefLabel, tableText);
}
