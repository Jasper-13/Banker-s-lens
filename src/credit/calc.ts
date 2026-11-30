/**
 * Credit calculation DSL.
 *
 * Same idea as the Phase 1 metric engine: every credit figure is defined once as an expression
 * tree. The tree is evaluated in TypeScript for the screen and rendered as an Excel formula for
 * the export, so the two cannot drift apart (scripts/parity.sh proves it against LibreOffice).
 *
 * Values are numbers or null ("not meaningful"). Null propagates through arithmetic, comparisons
 * and MIN/MAX. In Excel null is the empty string and any error is caught by an outer IFERROR.
 *
 * Reference names:  in.<key> credit input   p.<key> parameter   m.<key> Phase 1 metric (latest year)
 *                   f.<key> Phase 1 input line (latest year)   c.<key> an EARLIER credit calc
 *                   k.<key> macro indicator in use (Phase 3)
 */

export type Op = '+' | '-' | '*' | '/' | '^';
export type CmpOp = '>=' | '>' | '<=' | '<' | '=';

export type CExpr =
  | { k: 'num'; v: number }
  | { k: 'nm' }
  | { k: 'ref'; name: string }
  | { k: 'bin'; op: Op; a: CExpr; b: CExpr }
  /** Comparison: 1 when true, 0 when false, null if either side is null. */
  | { k: 'cmp'; op: CmpOp; a: CExpr; b: CExpr }
  /** MIN or MAX: null if any argument is null. */
  | { k: 'fn'; fn: 'MIN' | 'MAX'; args: CExpr[] }
  /** Non-zero test gives `then`, zero gives `else`, null test gives null. */
  | { k: 'if'; test: CExpr; then: CExpr; else: CExpr }
  /** `then` when the test is a number, otherwise `else`. */
  | { k: 'ifnum'; test: CExpr; then: CExpr; else: CExpr }
  /** Value from a parameter table row (idx is 1-based). Out of range gives null. */
  | { k: 'tbl'; table: string; col: string; idx: CExpr };

/* ------------------------------- builders ------------------------------- */

export const num = (v: number): CExpr => ({ k: 'num', v });
export const NM: CExpr = { k: 'nm' };
export const ref = (name: string): CExpr => ({ k: 'ref', name });
export const I = (key: string) => ref('in.' + key);
export const P = (key: string) => ref('p.' + key);
export const M = (key: string) => ref('m.' + key);
export const F = (key: string) => ref('f.' + key);
export const C = (key: string) => ref('c.' + key);
/** Macro indicator value in use (see src/macro). n.m. when the indicator has no value. */
export const K = (key: string) => ref('k.' + key);

const bin = (op: Op, a: CExpr, b: CExpr): CExpr => ({ k: 'bin', op, a, b });
export const add = (a: CExpr, ...rest: CExpr[]): CExpr => rest.reduce((x, y) => bin('+', x, y), a);
export const sub = (a: CExpr, b: CExpr): CExpr => bin('-', a, b);
export const mul = (a: CExpr, b: CExpr): CExpr => bin('*', a, b);
export const div = (a: CExpr, b: CExpr): CExpr => bin('/', a, b);
export const pow = (a: CExpr, b: CExpr): CExpr => bin('^', a, b);
export const cmp = (op: CmpOp, a: CExpr, b: CExpr): CExpr => ({ k: 'cmp', op, a, b });
export const min = (...args: CExpr[]): CExpr => ({ k: 'fn', fn: 'MIN', args });
export const max = (...args: CExpr[]): CExpr => ({ k: 'fn', fn: 'MAX', args });
export const iff = (test: CExpr, a: CExpr, b: CExpr): CExpr => ({ k: 'if', test, then: a, else: b });
export const ifnum = (test: CExpr, a: CExpr, b: CExpr): CExpr => ({ k: 'ifnum', test, then: a, else: b });
export const tbl = (table: string, col: string, idx: CExpr): CExpr => ({ k: 'tbl', table, col, idx });
export const sum = (items: CExpr[]): CExpr => add(items[0], ...items.slice(1));

/* ------------------------------ TS evaluation ----------------------------- */

export interface Env {
  ref(name: string): number | null;
  /** idx is already truncated to an integer; return null when out of range. */
  tbl(table: string, col: string, idx: number): number | null;
}

export function evaluate(e: CExpr, env: Env): number | null {
  switch (e.k) {
    case 'num':
      return e.v;
    case 'nm':
      return null;
    case 'ref':
      return env.ref(e.name);
    case 'bin': {
      const a = evaluate(e.a, env);
      const b = evaluate(e.b, env);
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
        case '/':
          if (b === 0) return null;
          r = a / b;
          break;
        default:
          r = Math.pow(a, b);
      }
      return Number.isFinite(r) ? r : null;
    }
    case 'cmp': {
      const a = evaluate(e.a, env);
      const b = evaluate(e.b, env);
      if (a === null || b === null) return null;
      switch (e.op) {
        case '>=':
          return a >= b ? 1 : 0;
        case '>':
          return a > b ? 1 : 0;
        case '<=':
          return a <= b ? 1 : 0;
        case '<':
          return a < b ? 1 : 0;
        default:
          return a === b ? 1 : 0;
      }
    }
    case 'fn': {
      const vals = e.args.map((x) => evaluate(x, env));
      if (vals.some((v) => v === null)) return null;
      const nums = vals as number[];
      return e.fn === 'MIN' ? Math.min(...nums) : Math.max(...nums);
    }
    case 'if': {
      const t = evaluate(e.test, env);
      if (t === null) return null;
      return evaluate(t !== 0 ? e.then : e.else, env);
    }
    case 'ifnum': {
      const t = evaluate(e.test, env);
      return evaluate(t !== null ? e.then : e.else, env);
    }
    case 'tbl': {
      const idx = evaluate(e.idx, env);
      if (idx === null) return null;
      return env.tbl(e.table, e.col, Math.trunc(idx));
    }
  }
}

/* ------------------------------ Excel output ------------------------------ */

export interface XlCtx {
  /** Excel expression for a named reference (a cell address, or a guarded expression). */
  ref(name: string): string;
  /** Absolute range of one numeric column of a parameter table. */
  range(table: string, col: string): string;
  /** Number of rows in a parameter table. */
  rows(table: string): number;
}

/**
 * Render as an Excel expression (no leading "="). The sheet writer wraps the result in
 * IFERROR(...,""). Comparisons and MIN/MAX are guarded so that an empty-string "not meaningful"
 * cell behaves exactly like null in the TypeScript evaluator (plain Excel would treat "" as
 * greater than any number and would ignore it in MIN and MAX).
 */
export function toExcel(e: CExpr, x: XlCtx): string {
  const r = (y: CExpr) => toExcel(y, x);
  switch (e.k) {
    case 'num':
      return e.v < 0 ? `(${e.v})` : String(e.v);
    case 'nm':
      return '""';
    case 'ref':
      return x.ref(e.name);
    case 'bin':
      return `(${r(e.a)}${e.op}${r(e.b)})`;
    case 'cmp': {
      const a = r(e.a);
      const b = r(e.b);
      return `IF(AND(ISNUMBER(${a}),ISNUMBER(${b})),(${a}${e.op}${b})*1,"")`;
    }
    case 'fn': {
      const args = e.args.map(r).join(',');
      return `IF(COUNT(${args})=${e.args.length},${e.fn}(${args}),"")`;
    }
    case 'if':
      return `IF(${r(e.test)},${r(e.then)},${r(e.else)})`;
    case 'ifnum':
      return `IF(ISNUMBER(${r(e.test)}),${r(e.then)},${r(e.else)})`;
    case 'tbl': {
      const idx = r(e.idx);
      return `IF(AND(ISNUMBER(${idx}),${idx}>=1,${idx}<=${x.rows(e.table)}),INDEX(${x.range(e.table, e.col)},${idx}),"")`;
    }
  }
}

/* ---------------------------- dependency scan ----------------------------- */

export function collect(e: CExpr, out: { refs: Set<string>; tables: Set<string> } = { refs: new Set(), tables: new Set() }) {
  switch (e.k) {
    case 'ref':
      out.refs.add(e.name);
      break;
    case 'bin':
    case 'cmp':
      collect(e.a, out);
      collect(e.b, out);
      break;
    case 'fn':
      e.args.forEach((a) => collect(a, out));
      break;
    case 'if':
    case 'ifnum':
      collect(e.test, out);
      collect(e.then, out);
      collect(e.else, out);
      break;
    case 'tbl':
      out.tables.add(`${e.table}.${e.col}`);
      collect(e.idx, out);
      break;
    default:
      break;
  }
  return out;
}

/* ------------------------------ plain words ------------------------------- */

/** Readable formula for the Definitions column and docs. No dashes used as punctuation. */
export function toText(e: CExpr, label: (name: string) => string, tableLabel: (table: string, col: string) => string): string {
  const go = (x: CExpr): string => {
    switch (x.k) {
      case 'num':
        return String(x.v);
      case 'nm':
        return 'n.m.';
      case 'ref':
        return label(x.name);
      case 'bin': {
        if (x.op === '+') {
          // a chain of additions reads better flat: (a + b + c) rather than (((a + b) + c)
          const terms: CExpr[] = [];
          let cur: CExpr = x;
          while (cur.k === 'bin' && cur.op === '+') {
            terms.unshift(cur.b);
            cur = cur.a;
          }
          terms.unshift(cur);
          return `(${terms.map(go).join(' + ')})`;
        }
        const op = x.op === '*' ? 'x' : x.op === '^' ? 'to the power of' : x.op;
        return `(${go(x.a)} ${op} ${go(x.b)})`;
      }
      case 'cmp':
        return `(${go(x.a)} ${x.op} ${go(x.b)})`;
      case 'fn':
        return `${x.fn === 'MIN' ? 'lower of' : 'higher of'}(${x.args.map(go).join(', ')})`;
      case 'if':
        return `if ${go(x.test)} then ${go(x.then)} otherwise ${go(x.else)}`;
      case 'ifnum':
        return `if ${go(x.test)} is available then ${go(x.then)} otherwise ${go(x.else)}`;
      case 'tbl':
        return `${tableLabel(x.table, x.col)} for ${go(x.idx)}`;
    }
  };
  const s = go(e);
  return s.startsWith('(') && s.endsWith(')') && balanced(s.slice(1, -1)) ? s.slice(1, -1) : s;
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
