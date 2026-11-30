import { A_BY_KEY, A_TEXT_LABEL } from '../appraisal/inputs';
import { INPUT_BY_KEY } from '../credit/inputs';
import { FIELD_BY_KEY } from '../engine/fields';
import type { Company } from '../engine/types';
import { V_BY_KEY, V_TEXT_LABEL } from '../valuation/inputs';

/**
 * Phase 7 polish: a log of what changed in the inputs between recorded versions of a memo.
 * A snapshot is every input the memos rely on, as label -> text. Two snapshots are compared to list what changed.
 * Nothing here calculates anything about the company: it only records and compares what was typed.
 */
export type Snapshot = Record<string, string>;

export interface MemoLogEntry {
  version: string;
  date: string;
  by: string;
  note: string;
  /** What changed since the previous recorded version, capped at MAX_CHANGES lines. Empty for the starting point. */
  changes: string[];
  /** The true number of changes, which may exceed the lines kept. */
  count: number;
  /** True for the first recorded version, which is the starting point and lists nothing. */
  start?: boolean;
}

export interface MemoLog {
  /** The inputs as they were when the latest version was recorded. */
  base: Snapshot;
  entries: MemoLogEntry[];
}

export const MAX_CHANGES = 200;
const MAX_ENTRIES = 200;
const MAX_KEYS = 3000;

const money = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 2 });
const percent = (x: number) => `${+(x * 100).toFixed(4)}%`;
const plain = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 6 });
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Every input the memos rely on, written as label -> text. Only entered values are included. */
export function snapshotInputs(company: Company): Snapshot {
  const s: Snapshot = {};
  const put = (label: string, v: string) => {
    if (v.trim() !== '') s[label] = v;
  };
  put('Company: name', company.name);
  put('Company: sector', company.sector);
  put('Company: currency', company.currency);
  put('Company: unit', company.unit);

  for (const y of [...company.years].sort((a, b) => a - b)) {
    const row = company.data[String(y)] ?? {};
    for (const [k, v] of Object.entries(row)) if (isNum(v)) put(`Financials: ${FIELD_BY_KEY[k]?.label ?? k} ${y}`, money(v));
  }

  for (const [k, v] of Object.entries(company.credit?.v ?? {})) {
    const d = INPUT_BY_KEY[k];
    if (isNum(v)) put(`Credit: ${d?.label ?? k}`, d?.kind === 'pct' ? percent(v) : d?.kind === 'money' ? money(v) : plain(v));
  }
  if (company.credit?.reason) put('Credit: reason for any override', company.credit.reason);

  for (const [k, v] of Object.entries(company.valuation?.v ?? {})) {
    const d = V_BY_KEY[k];
    if (isNum(v)) put(`Valuation: ${d?.label ?? k}`, d?.kind === 'pct' ? percent(v) : d?.kind === 'money' ? money(v) : plain(v));
  }
  for (const [k, v] of Object.entries(company.valuation?.text ?? {})) put(`Valuation: ${V_TEXT_LABEL[k as keyof typeof V_TEXT_LABEL] ?? k}`, String(v));

  for (const [k, v] of Object.entries(company.appraisal?.v ?? {})) {
    const d = A_BY_KEY[k];
    if (isNum(v)) put(`Appraisal: ${d?.label ?? k}`, d?.kind === 'pct' ? percent(v) : d?.kind === 'money' ? money(v) : plain(v));
  }
  for (const [k, v] of Object.entries(company.appraisal?.flows ?? {}).sort((a, b) => Number(a[0]) - Number(b[0]))) if (isNum(v)) put(`Appraisal: cash flow, year ${k}`, money(v));
  for (const [k, v] of Object.entries(company.appraisal?.text ?? {})) put(`Appraisal: ${A_TEXT_LABEL[k as keyof typeof A_TEXT_LABEL] ?? k}`, String(v));
  return s;
}

/** What changed from one snapshot to another, as plain sentences. Empty when nothing changed. */
export function diffSnapshots(prev: Snapshot, cur: Snapshot): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(cur)) {
    if (!(k in prev)) out.push(`${k} entered: ${v}`);
    else if (prev[k] !== v) out.push(`${k} changed from ${prev[k]} to ${v}`);
  }
  for (const [k, v] of Object.entries(prev)) if (!(k in cur)) out.push(`${k} cleared (was ${v})`);
  return out;
}

/** Record a version: the changes since the last one are listed and the snapshot becomes the new base. */
export function recordVersion(log: MemoLog | undefined, company: Company, info: { version: string; date: string; by: string; note: string }): MemoLog {
  const cur = snapshotInputs(company);
  const first = !log || log.entries.length === 0;
  const all = first ? [] : diffSnapshots(log!.base, cur);
  const entry: MemoLogEntry = {
    version: info.version.trim().slice(0, 60),
    date: info.date,
    by: info.by.trim().slice(0, 120),
    note: info.note.trim().slice(0, 300),
    changes: all.slice(0, MAX_CHANGES),
    count: all.length,
    ...(first ? { start: true as const } : {}),
  };
  return { base: cur, entries: [...(log?.entries ?? []), entry].slice(-MAX_ENTRIES) };
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Read a stored or restored log defensively. Anything unusable is dropped. */
export function sanitizeMemoLog(x: unknown): MemoLog | undefined {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return undefined;
  const o = x as { base?: unknown; entries?: unknown };
  const base: Snapshot = {};
  if (typeof o.base === 'object' && o.base !== null && !Array.isArray(o.base)) {
    let n = 0;
    for (const [k, v] of Object.entries(o.base as Record<string, unknown>)) {
      if (n >= MAX_KEYS) break;
      if (typeof v === 'string' && k.length <= 200) {
        base[k] = v.slice(0, 300);
        n++;
      }
    }
  }
  const entries: MemoLogEntry[] = [];
  if (Array.isArray(o.entries)) {
    for (const e of o.entries.slice(-MAX_ENTRIES)) {
      if (typeof e !== 'object' || e === null) continue;
      const r = e as Record<string, unknown>;
      const date = str(r.date, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const changes = Array.isArray(r.changes) ? r.changes.filter((c): c is string => typeof c === 'string').slice(0, MAX_CHANGES).map((c) => c.slice(0, 400)) : [];
      const count = typeof r.count === 'number' && Number.isInteger(r.count) && r.count >= changes.length && r.count < 1e7 ? r.count : changes.length;
      entries.push({ version: str(r.version, 60), date, by: str(r.by, 120), note: str(r.note, 300), changes, count, ...(r.start === true ? { start: true as const } : {}) });
    }
  }
  return entries.length ? { base, entries } : undefined;
}
