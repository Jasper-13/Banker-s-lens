import type { Expr } from './types';

/* ----------------------------- builders ----------------------------- */

export const n = (v: number): Expr => ({ k: 'num', v });
/** Input field, current year. Blank counts as 0. */
export const f = (key: string): Expr => ({ k: 'field', key, lag: 0 });
/** Input field, prior year. */
export const fp = (key: string): Expr => ({ k: 'field', key, lag: 1 });
/** Input field that must be filled in; blank gives n.m. instead of 0. */
export const fs = (key: string): Expr => ({ k: 'field', key, lag: 0, strict: true });
export const m = (key: string): Expr => ({ k: 'metric', key, lag: 0 });
export const mp = (key: string): Expr => ({ k: 'metric', key, lag: 1 });
export const avgF = (key: string): Expr => ({ k: 'avg', src: 'field', key });
export const avgM = (key: string): Expr => ({ k: 'avg', src: 'metric', key });

const bin = (op: '+' | '-' | '*' | '/', a: Expr, b: Expr): Expr => ({ k: 'bin', op, a, b });
export const add = (a: Expr, ...rest: Expr[]): Expr => rest.reduce((acc, x) => bin('+', acc, x), a);
export const sub = (a: Expr, ...rest: Expr[]): Expr => rest.reduce((acc, x) => bin('-', acc, x), a);
export const mul = (a: Expr, b: Expr): Expr => bin('*', a, b);
/** Plain division: a zero denominator gives n.m. */
export const div = (a: Expr, b: Expr): Expr => bin('/', a, b);
/** Division that is only meaningful when the denominator is positive. */
export const divp = (a: Expr, b: Expr): Expr => ({ k: 'divp', a, b });
export const abs = (a: Expr): Expr => ({ k: 'abs', a });
/** Positive part: the amount when above zero, otherwise 0. */
export const pos = (a: Expr): Expr => ({ k: 'pos', a });

/* --------------------------- TS evaluation -------------------------- */

export interface EvalCtx {
  /** Blank counts as 0. Returns null when the year has no data at all or is out of range. */
  field(key: string, yi: number): number | null;
  /** Returns null when the field is blank (or the year has no data). */
  fieldStrict(key: string, yi: number): number | null;
  metric(key: string, yi: number): number | null;
}

export function evaluate(e: Expr, ctx: EvalCtx, yi: number): number | null {
  switch (e.k) {
    case 'num':
      return e.v;
    case 'field': {
      const i = yi - e.lag;
      if (i < 0) return null;
      return e.strict ? ctx.fieldStrict(e.key, i) : ctx.field(e.key, i);
    }
    case 'metric': {
      const i = yi - e.lag;
      if (i < 0) return null;
      return ctx.metric(e.key, i);
    }
    case 'avg': {
      const get = (i: number) => (e.src === 'field' ? ctx.field(e.key, i) : ctx.metric(e.key, i));
      const cur = get(yi);
      if (cur === null) return null;
      const prev = yi > 0 ? get(yi - 1) : null;
      return prev === null ? cur : (cur + prev) / 2;
    }
    case 'bin': {
      const a = evaluate(e.a, ctx, yi);
      const b = evaluate(e.b, ctx, yi);
      if (a === null || b === null) return null;
      let r: number;
      switch (e.op) {
        case '+':
          r = a + b;
          break;
        case '-':
          r = a - b;
          break;
        case '*':
          r = a * b;
          break;
        default:
          if (b === 0) return null;
          r = a / b;
      }
      return Number.isFinite(r) ? r : null;
    }
    case 'divp': {
      const a = evaluate(e.a, ctx, yi);
      const b = evaluate(e.b, ctx, yi);
      if (a === null || b === null || !(b > 0)) return null;
      const r = a / b;
      return Number.isFinite(r) ? r : null;
    }
    case 'abs': {
      const a = evaluate(e.a, ctx, yi);
      return a === null ? null : Math.abs(a);
    }
    case 'pos': {
      const a = evaluate(e.a, ctx, yi);
      return a === null ? null : Math.max(a, 0);
    }
  }
}

/* ------------------------- Excel formula output ---------------------- */

export interface ExcelRefs {
  /** Cell reference of an input field for the year at index yi, e.g. Inputs!D12 */
  field(key: string, yi: number): string;
  /** Optional. The cell that says whether the field was entered, for a strict reference, when field() points at a copy that turns a blank into 0. */
  fieldPresent?(key: string, yi: number): string;
  /** Cell reference of a metric for the year at index yi, e.g. Analysis!D20 */
  metric(key: string, yi: number): string;
  /** Absolute-row range covering every input row for the year at index yi. */
  dataRange(yi: number): string;
}

/**
 * Render an expression as an Excel formula (without the leading "=").
 * Returns null when the expression needs a prior year that does not exist
 * (first column), in which case the cell is left empty.
 *
 * Semantics mirror evaluate():
 *  - a year with no inputs at all gives ""
 *  - any error (division by zero, text in arithmetic) gives ""
 *  - blank inputs count as 0 (native Excel behaviour)
 */
export function toExcelFormula(e: Expr, refs: ExcelRefs, yi: number): string | null {
  const guards = new Set<number>([yi]);
  const body = render(e, refs, yi, guards);
  if (body === null) return null;
  const conds = [...guards].sort((a, b) => a - b).map((g) => `COUNT(${refs.dataRange(g)})=0`);
  const guard = conds.length === 1 ? conds[0] : `OR(${conds.join(',')})`;
  return `IF(${guard},"",IFERROR(${body},""))`;
}

function render(e: Expr, refs: ExcelRefs, yi: number, guards: Set<number>): string | null {
  switch (e.k) {
    case 'num':
      return e.v < 0 ? `(${e.v})` : String(e.v);
    case 'field': {
      const i = yi - e.lag;
      if (i < 0) return null;
      if (e.lag) guards.add(i);
      const ref = refs.field(e.key, i);
      // A strict reference is blank when nothing was entered. refs.fieldPresent lets a sheet that copies the inputs (the scenario
      // sheet, where a blank copies as 0) point that test at the original input cell.
      const test = refs.fieldPresent ? refs.fieldPresent(e.key, i) : ref;
      return e.strict ? `IF(ISNUMBER(${test}),${ref},"")` : ref;
    }
    case 'metric': {
      const i = yi - e.lag;
      if (i < 0) return null;
      return refs.metric(e.key, i);
    }
    case 'avg': {
      const cur = e.src === 'field' ? refs.field(e.key, yi) : refs.metric(e.key, yi);
      if (yi === 0) return cur;
      const prev = e.src === 'field' ? refs.field(e.key, yi - 1) : refs.metric(e.key, yi - 1);
      const test = e.src === 'field' ? `COUNT(${refs.dataRange(yi - 1)})>0` : `ISNUMBER(${prev})`;
      return `IF(${test},(${cur}+${prev})/2,${cur})`;
    }
    case 'bin': {
      const a = render(e.a, refs, yi, guards);
      const b = render(e.b, refs, yi, guards);
      if (a === null || b === null) return null;
      return `(${a}${e.op}${b})`;
    }
    case 'divp': {
      const a = render(e.a, refs, yi, guards);
      const b = render(e.b, refs, yi, guards);
      if (a === null || b === null) return null;
      return `IF(${b}>0,${a}/${b},"")`;
    }
    case 'abs': {
      const a = render(e.a, refs, yi, guards);
      return a === null ? null : `ABS(${a})`;
    }
    case 'pos': {
      // "+0" forces a calculation, so a text cell (n.m.) gives an error and then "" instead of being ignored by MAX.
      const a = render(e.a, refs, yi, guards);
      return a === null ? null : `MAX(${a}+0,0)`;
    }
  }
}

/* --------------------------- dependency scan ------------------------- */

export function collectRefs(e: Expr, out: { fields: Set<string>; metrics: Set<string> } = { fields: new Set(), metrics: new Set() }) {
  switch (e.k) {
    case 'field':
      out.fields.add(e.key);
      break;
    case 'metric':
      out.metrics.add(e.key);
      break;
    case 'avg':
      (e.src === 'field' ? out.fields : out.metrics).add(e.key);
      break;
    case 'bin':
    case 'divp':
      collectRefs(e.a, out);
      collectRefs(e.b, out);
      break;
    case 'abs':
    case 'pos':
      collectRefs(e.a, out);
      break;
    case 'num':
      break;
  }
  return out;
}

/* ----------------------------- plain text ---------------------------- */

/** Human-readable formula, used for the Definitions sheet and docs. No dashes as punctuation. */
export function toText(e: Expr, label: (kind: 'field' | 'metric', key: string) => string): string {
  const strip = (s: string) => (s.startsWith('(') && s.endsWith(')') && balanced(s.slice(1, -1)) ? s.slice(1, -1) : s);
  const go = (x: Expr): string => {
    switch (x.k) {
      case 'num':
        return String(x.v);
      case 'field':
        return (x.lag ? 'prior year ' : '') + label('field', x.key);
      case 'metric':
        return (x.lag ? 'prior year ' : '') + label('metric', x.key);
      case 'avg':
        return `average ${label(x.src, x.key)}`;
      case 'bin':
        return `(${go(x.a)} ${x.op === '*' ? 'x' : x.op} ${go(x.b)})`;
      case 'divp':
        return `(${go(x.a)} / ${go(x.b)})`;
      case 'abs':
        return `absolute(${strip(go(x.a))})`;
      case 'pos':
        return `positive part(${strip(go(x.a))})`;
    }
  };
  return strip(go(e));
}

function balanced(s: string): boolean {
  let d = 0;
  for (const ch of s) {
    if (ch === '(') d++;
    else if (ch === ')') {
      d--;
      if (d < 0) return false;
    }
  }
  return d === 0;
}
