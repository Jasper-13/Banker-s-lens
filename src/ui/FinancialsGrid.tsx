import { Fragment, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { FIELDS, SECTIONS, fmtMoney, monthsOf, parseNum, yearLabel } from '../engine';
import type { Analysis, Company } from '../engine';

export interface CellUpdate {
  year: number;
  key: string;
  value: number | null;
}

export type YearOp = 'addBefore' | 'addAfter' | 'removeFirst' | 'removeLast';

interface Props {
  company: Company;
  analysis: Analysis;
  onSet: (updates: CellUpdate[]) => void;
  onYears: (op: YearOp) => void;
  /** Set the months a year covers (1 to 12). 12 means a full year. */
  onMonths: (year: number, months: number | null) => void;
}

const FIELD_INDEX: Record<string, number> = Object.fromEntries(FIELDS.map((f, i) => [f.key, i]));

function NumCell({ value, r, c, onCommit }: { value: number | null; r: number; c: number; onCommit: (v: number | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const shown = draft !== null ? draft : value === null ? '' : value.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return (
    <input
      className={'cell' + (invalid ? ' invalid' : '')}
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      data-r={r}
      data-c={c}
      value={shown}
      onPaste={(e) => {
        // A multi-cell paste is applied by the grid. Drop this cell's stale draft so it shows
        // the pasted value and cannot overwrite it when focus leaves.
        if (/[\t\n]/.test(e.clipboardData.getData('text/plain').trim())) setDraft(null);
      }}
      onFocus={(e) => {
        setDraft(value === null ? '' : String(value));
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        setInvalid(false);
      }}
      onBlur={() => {
        if (draft !== null) {
          const parsed = parseNum(draft);
          if (parsed === undefined) setInvalid(true);
          else if (parsed !== value) onCommit(parsed);
        }
        setDraft(null);
      }}
    />
  );
}

/** One whole number from 1 to 12. Anything else is refused and the field goes red. */
function MonthsCell({ label, value, onCommit }: { label: string; value: number; onCommit: (months: number | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  return (
    <input
      className={'cell months' + (invalid ? ' invalid' : '')}
      aria-label={label}
      inputMode="numeric"
      autoComplete="off"
      value={draft ?? String(value)}
      onFocus={(e) => {
        setDraft(String(value));
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        setInvalid(false);
      }}
      onBlur={() => {
        if (draft !== null) {
          const t = draft.trim();
          const n = Number(t);
          if (t === '') onCommit(null);
          else if (!Number.isInteger(n) || n < 1 || n > 12) setInvalid(true);
          else if (n !== value) onCommit(n);
        }
        setDraft(null);
      }}
    />
  );
}

export function FinancialsGrid({ company, analysis, onSet, onYears, onMonths }: Props) {
  const [status, setStatus] = useState<string>('');
  const years = company.years;

  const value = (year: number, key: string): number | null => {
    const v = company.data[String(year)]?.[key];
    return typeof v === 'number' ? v : null;
  };

  function handlePaste(e: ClipboardEvent<HTMLTableElement>) {
    const t = e.target as HTMLInputElement;
    if (!t.dataset || t.dataset.r === undefined) return;
    const text = e.clipboardData.getData('text/plain');
    if (!/[\t\n]/.test(text.trim())) return; // a single value pastes normally
    e.preventDefault();
    const rows = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((l) => l.split('\t'));
    const r0 = Number(t.dataset.r);
    const c0 = Number(t.dataset.c);
    const updates: CellUpdate[] = [];
    let skipped = 0;
    rows.forEach((cols, i) =>
      cols.forEach((raw, j) => {
        const fi = r0 + i;
        const yi = c0 + j;
        if (fi >= FIELDS.length || yi >= years.length) {
          skipped++;
          return;
        }
        const parsed = parseNum(raw);
        if (parsed === undefined) {
          skipped++;
          return;
        }
        updates.push({ year: years[yi], key: FIELDS[fi].key, value: parsed });
      }),
    );
    onSet(updates);
    setStatus(`Pasted ${updates.length} cell${updates.length === 1 ? '' : 's'}${skipped ? `, ${skipped} skipped (outside the grid or not a number)` : ''}.`);
  }

  function handleKey(e: KeyboardEvent<HTMLTableElement>) {
    const t = e.target as HTMLInputElement;
    if (!t.dataset || t.dataset.r === undefined) return;
    const r = Number(t.dataset.r);
    const c = Number(t.dataset.c);
    let nr = r;
    if (e.key === 'Enter' || e.key === 'ArrowDown') nr = r + 1;
    else if (e.key === 'ArrowUp') nr = r - 1;
    else return;
    e.preventDefault();
    const next = document.querySelector<HTMLInputElement>(`input[data-r="${nr}"][data-c="${c}"]`);
    if (next) next.focus();
    else t.blur();
  }

  const m = analysis.metrics;
  const checks = years.map((y, i) => {
    if (!analysis.hasData[i]) return null;
    const gap = m.balance_gap[i];
    const gapPct = m.balance_gap_pct[i];
    const ni = m.ni_gap_pct[i];
    return {
      assets: m.total_assets[i],
      liabEq: (m.total_liabilities[i] ?? 0) + (value(y, 'equity') ?? 0),
      gap,
      balanced: gapPct !== null ? gapPct <= 0.005 : gap === 0,
      niState: ni === null ? 'none' : ni <= 0.005 ? 'ok' : 'bad',
    };
  });

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Financial statements</h2>
          <p className="sub">
            {company.currency} {company.unit}. Enter costs and outflows as positive numbers. Blank counts as 0. You can paste a block straight from Excel into any cell.
          </p>
        </div>
        <div className="btn-row">
          <button className="btn small" onClick={() => onYears('addBefore')}>
            + Earlier year
          </button>
          <button className="btn small" onClick={() => onYears('addAfter')}>
            + Later year
          </button>
          <button className="btn small ghost" onClick={() => onYears('removeFirst')} disabled={years.length <= 1} title={`Remove ${years[0]}`}>
            Remove {years[0]}
          </button>
          <button className="btn small ghost" onClick={() => onYears('removeLast')} disabled={years.length <= 1} title={`Remove ${years[years.length - 1]}`}>
            Remove {years[years.length - 1]}
          </button>
        </div>
      </div>
      {status && (
        <p className="status" role="status">
          {status}
        </p>
      )}
      <div className="table-wrap">
        <table className="fin" onPaste={handlePaste} onKeyDown={handleKey}>
          <thead>
            <tr>
              <th className="sticky-col">Line item</th>
              {years.map((y) => (
                <th key={y} className="num">
                  {yearLabel(y, monthsOf(company, y))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="months-row">
              <td className="sticky-col label" title="12 for a full year. For an interim period enter the months it covers, for example 9 for nine months. The income statement and cash flow of that year are then annualised (multiplied by 12 over the months) in every ratio, the rating, the scenarios and the valuation. Balance sheet figures are not changed. No allowance is made for seasonality.">
                Months in the period (12 = full year)
                <span className="hint-dot" aria-hidden="true"> i</span>
              </td>
              {years.map((y) => (
                <td key={y} className="num">
                  <MonthsCell label={`Months covered by ${y}`} value={monthsOf(company, y)} onCommit={(m) => onMonths(y, m)} />
                </td>
              ))}
            </tr>
            {SECTIONS.map((s) => (
              <Fragment key={s.id}>
                <tr className="band">
                  <td colSpan={years.length + 1}>{s.title}</td>
                </tr>
                {FIELDS.filter((f) => f.section === s.id).map((f) => (
                  <tr key={f.key}>
                    <td className="sticky-col label" title={f.hint}>
                      {f.label}
                      {f.hint && <span className="hint-dot" aria-label={f.hint}> i</span>}
                    </td>
                    {years.map((y, yi) => (
                      <td key={y} className="num">
                        <NumCell value={value(y, f.key)} r={FIELD_INDEX[f.key]} c={yi} onCommit={(v) => onSet([{ year: y, key: f.key, value: v }])} />
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
            <tr className="band">
              <td colSpan={years.length + 1}>Checks (calculated, not entered)</td>
            </tr>
            <tr className="calc">
              <td className="sticky-col label">Total assets</td>
              {checks.map((c, i) => (
                <td key={years[i]} className="num">
                  {c ? fmtMoney(c.assets) : ''}
                </td>
              ))}
            </tr>
            <tr className="calc">
              <td className="sticky-col label">Total liabilities plus equity</td>
              {checks.map((c, i) => (
                <td key={years[i]} className="num">
                  {c ? fmtMoney(c.liabEq) : ''}
                </td>
              ))}
            </tr>
            <tr className="calc">
              <td className="sticky-col label">Balance sheet check</td>
              {checks.map((c, i) => (
                <td key={years[i]} className={'num ' + (c ? (c.balanced ? 'ok' : 'bad') : '')}>
                  {c ? (c.balanced ? '✓ balances' : `⚠ gap ${fmtMoney(c.gap)}`) : ''}
                </td>
              ))}
            </tr>
            <tr className="calc">
              <td className="sticky-col label">Profit matches reported profit</td>
              {checks.map((c, i) => (
                <td key={years[i]} className={'num ' + (c ? (c.niState === 'ok' ? 'ok' : c.niState === 'bad' ? 'bad' : 'muted') : '')}>
                  {c ? (c.niState === 'ok' ? '✓ matches' : c.niState === 'bad' ? '⚠ differs' : 'not checked') : ''}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
