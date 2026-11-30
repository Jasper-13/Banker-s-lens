import { fmtMoney } from '../engine/format';

export type CalcFmt = 'money' | 'pct' | 'pct2' | 'x' | 'score' | 'int' | 'days' | 'yesno' | 'passfail' | 'grade' | 'stage' | 'class';
export type ParamFmt = 'pct' | 'pct2' | 'x' | 'score' | 'int' | 'days' | 'years';

export function fmtCalc(fmt: CalcFmt, v: number | null): string {
  if (v === null || !Number.isFinite(v)) return 'n.m.';
  switch (fmt) {
    case 'money':
      return fmtMoney(v, Math.abs(v) < 1000 ? 1 : 0);
    case 'pct':
      return `${(v * 100).toFixed(1)}%`;
    case 'pct2':
      return `${(v * 100).toFixed(2)}%`;
    case 'x':
      return `${v.toFixed(2)}x`;
    case 'score':
      return v.toFixed(2);
    case 'yesno':
      return v === 1 ? 'Yes' : 'No';
    case 'passfail':
      return v === 1 ? 'Pass' : 'Breach';
    default:
      return String(Math.round(v));
  }
}

export function fmtParam(fmt: ParamFmt, v: number): string {
  switch (fmt) {
    case 'pct':
      return `${+(v * 100).toFixed(2)}%`;
    case 'pct2':
      return `${+(v * 100).toFixed(2)}%`;
    case 'x':
      return `${v}x`;
    case 'years':
      return `${v} yr`;
    default:
      return String(v);
  }
}

export const CALC_EXCEL_FORMATS: Record<CalcFmt, string> = {
  money: '#,##0.0;(#,##0.0);"-"',
  pct: '0.0%',
  pct2: '0.00%',
  x: '0.00"x"',
  score: '0.00',
  int: '0',
  days: '0',
  yesno: '[=1]"Yes";[=0]"No";General',
  passfail: '[=1]"Pass";[=0]"Breach";General',
  grade: '0',
  stage: '0',
  class: '0',
};

export const PARAM_EXCEL_FORMATS: Record<ParamFmt, string> = {
  pct: '0.0%',
  pct2: '0.00%',
  x: '0.00"x"',
  score: '0.00',
  int: '0',
  days: '0',
  years: '0.0',
};
