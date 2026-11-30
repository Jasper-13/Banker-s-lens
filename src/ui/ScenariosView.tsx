import { useMemo, useState } from 'react';
import type { Analysis, Company } from '../engine/types';
import { fmtCalc } from '../credit/format';
import { BASIS_LABEL, LEAF_BY_ID, SHOCK_KEYS, TABLE_BY_KEY, cellId, resolveParams, type ParamOverrides } from '../credit/params';
import { macroValues, type MacroState } from '../macro/indicators';
import { FIELD_BY_KEY } from '../engine/fields';
import { EXPOSURE_DEFS, resolveExposure } from '../scenario/exposure';
import { STRESSED_FIELDS } from '../scenario/defs';
import { runScenarios } from '../scenario/run';
import { SUMMARY, summaryValue, type SummaryRow } from '../scenario/summary';
import { BasisBadge, NumberBox } from './credit/widgets';

interface Props {
  company: Company;
  analysis: Analysis;
  overrides: ParamOverrides;
  macro: MacroState;
  onCompany: (fn: (c: Company) => Company) => void;
  onOverrides: (next: ParamOverrides) => void;
}

const COLS = TABLE_BY_KEY.scn.cols;

function fmtDelta(row: SummaryRow, d: number): string {
  if (Math.abs(d) < 1e-12) return 'no change';
  const sign = d > 0 ? '+' : '';
  switch (row.fmt) {
    case 'pct':
    case 'pct2':
      return `${sign}${(d * 100).toFixed(row.fmt === 'pct2' ? 2 : 1)} pts`;
    case 'x':
      return `${sign}${d.toFixed(2)}x`;
    case 'grade':
    case 'stage':
    case 'int':
      return `${sign}${Math.round(d)}`;
    default:
      return `${sign}${fmtCalc('money', d)}`;
  }
}

export function ScenariosView({ company, analysis, overrides, macro, onCompany, onOverrides }: Props) {
  const [showLines, setShowLines] = useState(false);
  const params = resolveParams(overrides);
  const exposure = resolveExposure(company);
  const runs = useMemo(() => runScenarios(company, analysis, overrides, macro), [company, analysis, overrides, macro]);
  const hasData = runs[0].yearIndex >= 0;
  const year = hasData ? analysis.years[runs[0].yearIndex] : null;
  const macroSet = Object.values(macroValues(macro)).some((v) => v !== null);

  function setExposure(key: string, value: number | null) {
    onCompany((c) => {
      const v = { ...(c.exposure?.v ?? {}) };
      if (value === null) delete v[key];
      else v[key] = Math.min(1, Math.max(0, value));
      const next = { ...c };
      if (Object.keys(v).length) next.exposure = { v };
      else delete next.exposure;
      return next;
    });
  }

  function setShock(id: string, value: number | null) {
    const leaf = LEAF_BY_ID[id];
    const next = { ...overrides };
    if (value === null || value === leaf.value) delete next[id];
    else {
      let x = value;
      if (leaf.min !== undefined && x < leaf.min) x = leaf.min;
      if (leaf.max !== undefined && x > leaf.max) x = leaf.max;
      if (x === leaf.value) delete next[id];
      else next[id] = x;
    }
    onOverrides(next);
  }

  const shockIds = SHOCK_KEYS.flatMap((_, i) => COLS.map((c) => cellId('scn', i + 1, c.key)));
  const edited = shockIds.filter((id) => id in overrides).length;

  const lines = STRESSED_FIELDS.map((f) => f.field).filter((f) => runs.some((r) => hasData && (r.stressed.data[String(year)]?.[f] ?? 0) !== (company.data[String(year)]?.[f] ?? 0)));

  return (
    <div className="params">
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Scenarios</h2>
            <p className="sub">
              Base, downside and upside cases applied to {company.name || 'this company'}. Each case stresses the latest year ({year ?? 'no data yet'}) and re-runs the ratios and the whole credit assessment. Amounts in {company.currency} {company.unit}.
              This is a single step on the latest year, not a forecast, and the shock sizes are illustrative until you set your own.
            </p>
          </div>
        </div>
        {!hasData && <p className="banner info">Enter financials on the Financials tab first. Scenarios stress the latest year with data.</p>}
        {!macroSet && <p className="small-text muted">No macro indicators are set yet. Scenarios do not need them. They matter only for the cost of funds link (Credit, Parameters, Macro links).</p>}
      </section>

      <section className="panel" aria-label="Scenario results">
        <h3>Results</h3>
        <div className="table-wrap short">
          <table className="fin credit-table scen-table">
            <thead>
              <tr>
                <th className="label-col">Measure</th>
                {runs.map((r) => (
                  <th key={r.id} className="num">
                    {r.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SUMMARY.map((row) => {
                const vals = runs.map((r) => summaryValue(row, r));
                return (
                  <tr key={row.key}>
                    <td className="label">{row.label}</td>
                    {vals.map((v, i) => {
                      const b = vals[0];
                      const d = i > 0 && v !== null && b !== null ? v - b : null;
                      const worse = d !== null && row.better !== null && Math.abs(d) > 1e-12 && (row.better === 'high' ? d < 0 : d > 0);
                      const better = d !== null && row.better !== null && Math.abs(d) > 1e-12 && !worse;
                      return (
                        <td key={runs[i].id} className="num">
                          <div>{fmtCalc(row.fmt, v)}</div>
                          {d !== null && <div className={'small-text delta' + (worse ? ' worse' : better ? ' better' : '')}>{fmtDelta(row, d)}</div>}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="small-text muted">The change under each figure is against the Base column. A funding gap means the stress leaves the company with negative cash that it would need new money to cover.</p>
        <button type="button" className="link-btn" aria-expanded={showLines} onClick={() => setShowLines(!showLines)}>
          {showLines ? 'Hide stressed input lines' : 'Show which input lines changed'}
        </button>
        {showLines && (
          <div className="table-wrap short">
            <table className="fin credit-table">
              <thead>
                <tr>
                  <th className="label-col">Input line ({year})</th>
                  <th className="num">Entered</th>
                  {runs.map((r) => (
                    <th key={r.id} className="num">
                      {r.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.length === 0 && (
                  <tr>
                    <td className="label" colSpan={5}>
                      No line changes: every shock is zero in every scenario.
                    </td>
                  </tr>
                )}
                {lines.map((f) => (
                  <tr key={f}>
                    <td className="label">{FIELD_BY_KEY[f].label}</td>
                    <td className="num">{fmtCalc('money', company.data[String(year)]?.[f] ?? 0)}</td>
                    {runs.map((r) => (
                      <td key={r.id} className="num">
                        {fmtCalc('money', r.stressed.data[String(year)]?.[f] ?? 0)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <h3>How exposed is this company?</h3>
        <p className="small-text muted">Enter what share of the company is tied to the dollar or to floating rates. Blank counts as 0%, so a company with nothing entered feels only the volume, price and local cost shocks.</p>
        {EXPOSURE_DEFS.map((d) => (
          <div className="param-row" key={d.key}>
            <div className="param-label">
              <span>{d.label}</span>
              <p className="small-text muted">{d.hint}</p>
            </div>
            <div className="param-control">
              <NumberBox label={d.label} unit="pct" suffix="%" value={company.exposure?.v[d.key] ?? null} placeholder={String(exposure[d.key] * 100)} onCommit={(x) => setExposure(d.key, x)} />
            </div>
          </div>
        ))}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3>Scenario shocks</h3>
            <p className="small-text muted">{TABLE_BY_KEY.scn.note}</p>
            <div className="param-meta">
              <BasisBadge basis={TABLE_BY_KEY.scn.basis} />
              <span className="muted small-text">{TABLE_BY_KEY.scn.asOf}. {BASIS_LABEL[TABLE_BY_KEY.scn.basis]}.</span>
            </div>
          </div>
          <div className="btn-row">
            <span className="muted small-text">{edited === 0 ? 'Nothing edited' : `${edited} edited`}</span>
            <button
              type="button"
              className="btn small"
              disabled={edited === 0}
              onClick={() => {
                const next = { ...overrides };
                for (const id of shockIds) delete next[id];
                onOverrides(next);
              }}
            >
              Reset shocks
            </button>
          </div>
        </div>
        <div className="table-wrap short">
          <table className="fin credit-table">
            <thead>
              <tr>
                <th className="label-col">Shock</th>
                {COLS.map((c) => (
                  <th key={c.key} className="num">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TABLE_BY_KEY.scn.rows.map((r, i) => (
                <tr key={r.label}>
                  <td className="label">{r.label}</td>
                  {COLS.map((c) => {
                    const id = cellId('scn', i + 1, c.key);
                    return (
                      <td key={c.key} className={'num cell-edit' + (id in overrides ? ' edited' : '')}>
                        <NumberBox label={`${r.label}, ${c.label}`} unit="pct" suffix="%" value={params[id]} onCommit={(x) => setShock(id, x)} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h3>What the stress does and leaves out</h3>
        <ul className="small-text limits">
          <li>One step on the latest year with data. There is no multi-year path, no feedback between years and no refinancing.</li>
          <li>Cost of sales moves with volume and unit cost. Operating expenses move with unit cost only. Depreciation, capital expenditure, dividends and principal repaid stay as entered.</li>
          <li>Receivables follow revenue. Inventories and payables follow cost of sales. The cash difference is the funding need, so cash can go negative.</li>
          <li>Tax moves with profit before tax at the company's own effective rate and never goes below zero. Foreign currency debt is revalued and the loss is non-cash.</li>
          <li>The credit run uses the same proposal and qualitative scores in every scenario. Only the stressed ratios, the PD multiplier and the cost of funds change.</li>
        </ul>
      </section>
    </div>
  );
}
