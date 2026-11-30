import type { Fmt } from './types';

export const NM = 'n.m.';

export function fmtMoney(v: number | null, digits = 0): string {
  if (v === null || !Number.isFinite(v)) return NM;
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return v < 0 ? `(${s})` : s;
}

export function fmtMetric(fmt: Fmt, v: number | null): string {
  if (v === null || !Number.isFinite(v)) return NM;
  switch (fmt) {
    case 'money':
      return fmtMoney(v);
    case 'pct':
      return `${(v * 100).toFixed(1)}%`;
    case 'x':
      return `${v.toFixed(2)}x`;
    case 'xnc':
      return v < 0 ? 'Net cash' : `${v.toFixed(2)}x`;
    case 'days':
      return v.toFixed(0);
    case 'score':
      return v.toFixed(2);
  }
}

/** Excel number formats matching fmtMetric. */
export const EXCEL_FORMATS: Record<Fmt, string> = {
  money: '#,##0;(#,##0);"-"',
  pct: '0.0%',
  x: '0.00"x"',
  xnc: '0.00"x";"Net cash";0.00"x"',
  days: '0',
  score: '0.00',
};

export const FMT_UNIT: Record<Fmt, string> = {
  money: 'amount',
  pct: '%',
  x: 'times',
  xnc: 'times',
  days: 'days',
  score: 'score',
};

/** Parse pasted or typed numbers: 1,234 | (1,234) | -1234 | 12.5 | NGN 1,200. Returns undefined if invalid, null if blank. */
export function parseNum(input: string): number | null | undefined {
  let s = input.trim();
  if (s === '' || s === '-' || s === '–' || s === '—') return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/−/g, '-').replace(/[,\s₦$]|NGN|USD/gi, '');
  if (s.startsWith('-')) {
    neg = !neg;
    s = s.slice(1);
  }
  if (s === '' || !/^\d*\.?\d*$/.test(s) || s === '.') return undefined;
  const v = Number(s);
  if (!Number.isFinite(v)) return undefined;
  return neg ? -v : v;
}
