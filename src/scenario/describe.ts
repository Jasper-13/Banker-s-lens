import { FIELD_BY_KEY } from '../engine/fields';
import { toText } from '../credit/calc';
import { LEAF_BY_ID, SHOCK_KEYS } from '../credit/params';
import { STRESS_BY_KEY, type StressDef } from './defs';
import { EXPOSURE_BY_KEY } from './exposure';

const SHOCK_LABEL: Record<string, string> = {
  fx: 'naira depreciation',
  rate: 'change in floating interest rates',
  vol: 'change in sales volume',
  price: 'change in selling prices',
  infl: 'local cost inflation',
  pdf: 'change in PDs',
  cofd: 'change in cost of funds',
};

/** Plain words for a reference used in a stress calc. */
export function stressRefLabel(name: string): string {
  const dot = name.indexOf('.');
  const ns = name.slice(0, dot);
  const key = name.slice(dot + 1);
  switch (ns) {
    case 's':
      return `scenario ${SHOCK_LABEL[key] ?? key}`;
    case 'e':
      return `company share: ${EXPOSURE_BY_KEY[key]?.label.toLowerCase() ?? key}`;
    case 'f':
      return `${FIELD_BY_KEY[key]?.label ?? key} (latest year)`;
    case 'p':
      return LEAF_BY_ID[key]?.label ?? key;
    case 'c':
      return STRESS_BY_KEY[key]?.label ?? key;
    default:
      return name;
  }
}

export function stressText(d: StressDef): string {
  return toText(d.expr, stressRefLabel, (t, c) => `${c} from the ${t} table`);
}

export const SHOCK_ROW: Record<string, number> = Object.fromEntries(SHOCK_KEYS.map((k, i) => [k, i + 1]));
