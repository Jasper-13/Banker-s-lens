import { FIELD_BY_KEY } from '../engine/fields';
import { METRIC_BY_KEY } from '../engine/metrics';
import { toText } from './calc';
import { CALC_BY_KEY, type CalcDef } from './defs';
import { INPUT_BY_KEY } from './inputs';
import { INDICATOR_BY_KEY } from '../macro/indicators';
import { LEAF_BY_ID, TABLE_BY_KEY } from './params';

/** Plain words for any reference name. */
export function refLabel(name: string): string {
  const dot = name.indexOf('.');
  const ns = name.slice(0, dot);
  const key = name.slice(dot + 1);
  switch (ns) {
    case 'in':
      return INPUT_BY_KEY[key]?.label ?? key;
    case 'p':
      return LEAF_BY_ID[key]?.label ?? key;
    case 'm':
      return `${METRIC_BY_KEY[key]?.label ?? key} (latest year)`;
    case 'f':
      return `${FIELD_BY_KEY[key]?.label ?? key} (latest year)`;
    case 'c':
      return CALC_BY_KEY[key]?.label ?? key;
    case 'k':
      return `${INDICATOR_BY_KEY[key]?.label ?? key} (Macro tab)`;
    case 'x':
      return 'Company has financial data';
    default:
      return name;
  }
}

export function tableText(table: string, col: string): string {
  const t = TABLE_BY_KEY[table];
  const c = t?.cols.find((x) => x.key === col);
  return `${c?.label ?? col} from the ${table} table`;
}

export function formulaText(c: CalcDef): string {
  return toText(c.expr, refLabel, tableText);
}
