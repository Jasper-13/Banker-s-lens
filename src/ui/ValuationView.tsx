import { useMemo, useState } from 'react';
import { fmtMetric, METRIC_BY_KEY } from '../engine';
import type { Analysis, Company } from '../engine/types';
import { fmtCalc } from '../credit/format';
import { overridesInGroups, VALUATION_GROUPS, type ParamOverrides } from '../credit/params';
import type { Curve } from '../fixedincome/curve';
import { interpolate } from '../fixedincome/curve';
import { isIsoDate, todayIso } from '../macro/indicators';
import { V_CALCS, V_CALC_BY_KEY, V_CHECKS } from '../valuation/defs';
import {
  dcfMissing,
  GOV_FACTORS,
  N_PROJ,
  rfFromCurve,
  sanitizeValuation,
  sanitizeVInput,
  suggestFromHistory,
  V_BY_KEY,
  V_TEXT_LABEL,
  valuationIssues,
  type VInputDef,
  type VTextKey,
} from '../valuation/inputs';
import { runValuation } from '../valuation/run';
import { ParamsEditor } from './credit/ParamsEditor';
import { NumberBox, PassMark, TextBox } from './credit/widgets';

interface Props {
  company: Company;
  analysis: Analysis;
  overrides: ParamOverrides;
  curves: Curve[];
  onCompany: (fn: (c: Company) => Company) => void;
  onOverrides: (next: ParamOverrides) => void;
}

type Sub = 'inputs' | 'dcf' | 'params';

/** The reference figure shown beside an input: the latest year of the metric that says what the company did. */
const REFERENCE: Record<string, string> = {
  tax: 'effective_tax',
  da_pct: 'da_pct_rev',
  capex_pct: 'capex_pct_rev',
  nwc_pct: 'nwc_pct_rev',
  kd: 'implied_kd',
};

const FORECAST_BLOCKS = ['rev', 'ebit', 'da', 'ebitda', 'taxop', 'nopat', 'capex', 'dnwc', 'fcff', 'df', 'pv'];

export function ValuationView({ company, analysis, overrides, curves, onCompany, onOverrides }: Props) {
  const [sub, setSub] = useState<Sub>('inputs');
  const result = useMemo(() => runValuation(company, analysis, overrides), [company, analysis, overrides]);
  const v = result.values;
  const inp = result.inputs;
  const show = (k: string) => fmtCalc(V_CALC_BY_KEY[k].fmt, v[k]);
  const li = result.yearIndex;
  const latestMetric = (key: string): number | null => (li >= 0 ? (analysis.metrics[key]?.[li] ?? null) : null);
  const missing = dcfMissing(inp);
  const issues = valuationIssues(company.valuation, todayIso());
  const fails = v.ck_fail ?? 0;
  const unit = `${company.currency} ${company.unit}`;

  function setNum(key: string, value: number | null) {
    onCompany((c) => {
      const cur = c.valuation ?? { v: {}, text: {} };
      const nextV = { ...cur.v };
      const clean = value === null ? undefined : sanitizeVInput(V_BY_KEY[key], value);
      if (clean === undefined) delete nextV[key];
      else nextV[key] = clean;
      const next = { ...c };
      const merged = sanitizeValuation({ v: nextV, text: cur.text });
      if (merged) next.valuation = merged;
      else delete next.valuation;
      return next;
    });
  }

  function setText(key: VTextKey, value: string) {
    onCompany((c) => {
      const cur = c.valuation ?? { v: {}, text: {} };
      const text = { ...cur.text };
      if (value.trim() === '') delete text[key];
      else text[key] = value;
      const next = { ...c };
      const merged = sanitizeValuation({ v: cur.v, text });
      if (merged) next.valuation = merged;
      else delete next.valuation;
      return next;
    });
  }

  /** Fill only the forecast inputs that are blank, from the company's own history. The analyst reviews every one. */
  function fillFromHistory() {
    const suggested = suggestFromHistory(company, analysis);
    onCompany((c) => {
      const cur = c.valuation ?? { v: {}, text: {} };
      const nextV = { ...cur.v };
      for (const [k, val] of Object.entries(suggested)) if (nextV[k] === undefined) nextV[k] = val;
      const merged = sanitizeValuation({ v: nextV, text: cur.text });
      return merged ? { ...c, valuation: merged } : c;
    });
  }

  function clearForecast() {
    if (!window.confirm('Clear the forecast inputs (growth, margins, tax, depreciation, capex, working capital and terminal growth)? Market data, the discount rate and governance scores stay.')) return;
    const drop = new Set([...Array.from({ length: N_PROJ }, (_, i) => `g${i + 1}`), ...Array.from({ length: N_PROJ }, (_, i) => `m${i + 1}`), 'tax', 'da_pct', 'capex_pct', 'nwc_pct', 'tg']);
    onCompany((c) => {
      const cur = c.valuation;
      if (!cur) return c;
      const nextV = Object.fromEntries(Object.entries(cur.v).filter(([k]) => !drop.has(k)));
      const merged = sanitizeValuation({ v: nextV, text: cur.text });
      const next = { ...c };
      if (merged) next.valuation = merged;
      else delete next.valuation;
      return next;
    });
  }

  function control(def: VInputDef) {
    const value = inp[def.key];
    if (def.kind === 'pct') return <NumberBox label={def.label} value={value} unit="pct" suffix="%" onCommit={(x) => setNum(def.key, x)} />;
    // A share price is in the currency alone. Shares are counted in the unit of the statements. Other amounts carry both.
    if (def.kind === 'money') return <NumberBox label={def.label} value={value} unit="money" suffix={def.key === 'price' ? company.currency : def.key === 'shares' ? company.unit : unit} onCommit={(x) => setNum(def.key, x)} />;
    return <NumberBox label={def.label} value={value} unit="plain" onCommit={(x) => setNum(def.key, x)} />;
  }

  function row(def: VInputDef) {
    const refKey = REFERENCE[def.key];
    const ref = refKey ? latestMetric(refKey) : null;
    return (
      <div className="credit-row" key={def.key}>
        <div className="credit-label">
          <span>{def.label}</span>
          {def.hint && <small className="muted">{def.hint}</small>}
          {refKey && ref !== null && <small className="muted">Latest year: {fmtMetric(METRIC_BY_KEY[refKey].fmt, ref)}</small>}
        </div>
        <div className="credit-control">{control(def)}</div>
      </div>
    );
  }

  const textRow = (key: VTextKey) => {
    const value = company.valuation?.text[key] ?? '';
    const isDate = key.endsWith('_asof');
    return (
      <div className="credit-row" key={key}>
        <div className="credit-label">
          <span>{V_TEXT_LABEL[key]}</span>
        </div>
        <div className="credit-control">
          <TextBox
            label={V_TEXT_LABEL[key]}
            type={isDate ? 'date' : 'text'}
            value={value}
            maxLength={isDate ? 10 : 300}
            placeholder={isDate ? undefined : 'Where the number comes from'}
            accept={isDate ? (t) => t === '' || isIsoDate(t) : undefined}
            onCommit={(t) => setText(key, t)}
          />
        </div>
      </div>
    );
  };

  const defs = (keys: string[]) => keys.map((k) => row(V_BY_KEY[k]));
  const latestYear = li >= 0 ? analysis.years[li] : null;
  const yearLabel = (t: number) => (latestYear === null ? `Year ${t}` : `Year ${t} (${latestYear + t})`);

  return (
    <>
      <section className="panel summary" aria-label="Valuation summary">
        <div className="panel-head">
          <div>
            <h2>Valuation</h2>
            <p className="sub">
              {latestYear === null
                ? 'Enter financials on the Financials tab first. The valuation uses the latest year with data.'
                : `Discounted cash flow from the end of ${latestYear}, five forecast years then a terminal value. Amounts in ${unit}. A DCF is only as good as its assumptions: every one is yours to set, and nothing is filled in for you.`}
            </p>
          </div>
        </div>

        {issues.length > 0 && (
          <p className="banner warn" role="status">
            {issues.join(' ')}
          </p>
        )}

        <div className="kpis">
          <div className="kpi">
            <div className="kpi-label">Equity value (DCF)</div>
            <div className="kpi-value">{show('eq_value')}</div>
            <div className="kpi-sub muted">{v.per_share === null ? 'Per share needs shares in issue' : `${show('per_share')} per share`}</div>
          </div>
          <div className="kpi" title="Equity value over market value, less one. Only as good as the assumptions.">
            <div className="kpi-label">DCF against market</div>
            <div className="kpi-value">{show('mos')}</div>
            <div className="kpi-sub muted">{v.mkt_cap === null ? 'Needs a share price and shares' : `Market value ${show('mkt_cap')}`}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Enterprise value (DCF)</div>
            <div className="kpi-value">{show('ev')}</div>
            <div className="kpi-sub muted">{show('ev_ebitda_dcf')} EBITDA</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Discount rate</div>
            <div className="kpi-value">{show('wacc')}</div>
            <div className="kpi-sub muted">Terminal growth {fmtCalc('pct2', inp.tg)}</div>
          </div>
          <div className="kpi" title="Return on invested capital after tax, less the discount rate. Above zero, growth adds value.">
            <div className="kpi-label">ROIC less discount rate</div>
            <div className="kpi-value">{show('roic_spread')}</div>
            <div className="kpi-sub muted">ROIC {show('roic_post')}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Free cash flow yield</div>
            <div className="kpi-value">{show('fcf_yield_avg')}</div>
            <div className="kpi-sub muted">Three year average, after interest</div>
          </div>
          <div className="kpi" title="Cash flow screen score, 0 to 100. See the Screener tab.">
            <div className="kpi-label">Screen score</div>
            <div className="kpi-value">{v.gem_score === null ? 'n.m.' : Math.round(v.gem_score)}</div>
            <div className="kpi-sub muted">
              {v.gates_failed === null ? '' : `${v.gates_failed} gate${v.gates_failed === 1 ? '' : 's'} failed`}
              {(v.prov_n ?? 0) > 0 && <span className="tag warn"> provisional</span>}
            </div>
          </div>
          <div className={'kpi' + (fails > 0 ? ' sev-high' : '')}>
            <div className="kpi-label">DCF checks failed</div>
            <div className="kpi-value">{fails}</div>
            <div className="kpi-sub muted">of {V_CHECKS.length}, see the DCF tab</div>
          </div>
        </div>

        {missing.length > 0 && latestYear !== null && (
          <details className="notes gap-top" open={sub === 'dcf'}>
            <summary>The DCF is not worked out yet: {missing.length} input{missing.length === 1 ? ' is' : 's are'} missing</summary>
            <ul className="plain-list">
              {missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
            <p className="muted small-text">Use the button on the Inputs tab to fill the forecast from the company history, then review every number.</p>
          </details>
        )}
      </section>

      <nav className="tabs sub-tabs" role="tablist" aria-label="Valuation sections">
        {(
          [
            ['inputs', 'Inputs'],
            ['dcf', 'DCF'],
            ['params', 'Parameters'],
          ] as [Sub, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={sub === id} className={'tab' + (sub === id ? ' active' : '')} onClick={() => setSub(id)}>
            {label}
            {id === 'params' && Object.keys(overridesInGroups(overrides, VALUATION_GROUPS)).length > 0 && <span className="count info">{Object.keys(overridesInGroups(overrides, VALUATION_GROUPS)).length}</span>}
          </button>
        ))}
      </nav>

      {sub === 'inputs' && (
        <div className="proposal">
          <section className="panel">
            <h3>Market data</h3>
            <p className="sub">Typed in by hand. Nothing is fetched. Record where each number comes from and its date, so the next reader can check it.</p>
            {defs(['price', 'shares'])}
            {textRow('px_source')}
            {textRow('px_asof')}
            {v.mkt_cap !== null && (
              <p className="muted small-text">
                Market value of equity: {show('mkt_cap')}. Enterprise value at market: {show('ev_mkt')}.
              </p>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h3>Forecast</h3>
                <p className="sub">
                  Five years after {latestYear ?? 'the latest year'}, in {company.currency} and so including inflation. The Latest year column shows what the company did, to anchor your view.
                </p>
              </div>
              <div className="btn-row">
                <button type="button" className="btn small" onClick={fillFromHistory} disabled={latestYear === null} title="Fills only the blank inputs, holding the recent past flat. These are starting points, not forecasts.">
                  Fill blanks from history
                </button>
                <button type="button" className="btn small" onClick={clearForecast}>
                  Clear forecast
                </button>
              </div>
            </div>
            <div className="table-wrap short">
              <table className="fin credit-table forecast-inputs">
                <thead>
                  <tr>
                    <th className="label-col">Driver</th>
                    <th className="num">Latest year</th>
                    {Array.from({ length: N_PROJ }, (_, i) => i + 1).map((t) => (
                      <th className="num" key={t}>
                        {yearLabel(t)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ['Revenue growth', 'g', 'revenue_growth'],
                      ['EBIT margin', 'm', 'ebit_margin'],
                    ] as [string, string, string][]
                  ).map(([label, prefix, metric]) => (
                    <tr key={prefix}>
                      <td className="label">{label}</td>
                      <td className="num muted">{fmtMetric('pct', latestMetric(metric))}</td>
                      {Array.from({ length: N_PROJ }, (_, i) => i + 1).map((t) => (
                        <td className="num" key={t}>
                          <NumberBox label={V_BY_KEY[`${prefix}${t}`].label} value={inp[`${prefix}${t}`]} unit="pct" suffix="%" onCommit={(x) => setNum(`${prefix}${t}`, x)} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="gap-top">{defs(['tax', 'da_pct', 'capex_pct', 'nwc_pct', 'tg'])}</div>
          </section>

          <section className="panel">
            <h3>Discount rate</h3>
            <p className="sub">
              Type a rate in directly, or build it from the risk-free rate, equity risk premium, beta, cost of borrowing and capital mix. Discount rate used now: <strong>{show('wacc')}</strong>.
            </p>
            {defs(['wacc_in'])}
            {defs(['rf'])}
            <RfHelper curves={curves} onApply={(r) => {
              setNum('rf', r.value);
              setText('rf_source', r.source);
              setText('rf_asof', r.asOf);
            }} />
            {textRow('rf_source')}
            {textRow('rf_asof')}
            {defs(['erp', 'beta', 'csp', 'kd', 'wd'])}
            {v.ke !== null && (
              <p className="muted small-text">
                Cost of equity {show('ke')}. Cost of borrowing after tax {show('kd_at')}. Built rate {show('wacc_build')}.
              </p>
            )}
          </section>

          <section className="panel">
            <h3>Other claims and assets</h3>
            {defs(['other_claims', 'other_assets'])}
          </section>

          <section className="panel">
            <h3>Governance and management</h3>
            <p className="sub">
              Score each factor from 1 (weak) to 5 (strong) from what you know of the company. A factor left unscored counts as the neutral default and the screen score is marked provisional.
            </p>
            <div className="qual-list">
              {GOV_FACTORS.map((g, i) => {
                const key = `gv${i + 1}`;
                const cur = inp[key];
                return (
                  <div className="credit-row" key={key}>
                    <div className="credit-label">
                      <span>{g.label}</span>
                      <small className="muted">{g.hint}</small>
                    </div>
                    <div className="credit-control">
                      <select aria-label={g.label} value={cur ?? ''} onChange={(e) => setNum(key, e.target.value === '' ? null : Number(e.target.value))}>
                        <option value="">Not scored</option>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {sub === 'dcf' && <DcfTables company={company} analysis={analysis} result={result} unit={unit} />}

      {sub === 'params' && (
        <ParamsEditor
          overrides={overrides}
          onChange={onOverrides}
          groups={VALUATION_GROUPS}
          title="Valuation parameters"
          intro="These set the sensitivity grid and one DCF check. They are shared across all companies and saved in this browser. Every value can be edited, and an edited value is marked and can be reset."
        />
      )}
    </>
  );
}

/** Read the risk-free rate off a curve typed on the Fixed income tab, and record where it came from. */
function RfHelper({ curves, onApply }: { curves: Curve[]; onApply: (r: { value: number; source: string; asOf: string }) => void }) {
  const [id, setId] = useState('');
  const [years, setYears] = useState('10');
  const curve = curves.find((c) => c.id === id) ?? null;
  const y = Number(years);
  const reading = curve && Number.isFinite(y) && y > 0 ? interpolate(curve, y) : null;

  if (curves.length === 0) {
    return <p className="muted small-text curve-helper">To read the risk-free rate from a curve, type one on the Fixed income tab first. Or enter the rate yourself below with its source and date.</p>;
  }
  return (
    <div className="curve-helper">
      <label className="field">
        <span>Read it from a curve</span>
        <select value={id} onChange={(e) => setId(e.target.value)} aria-label="Curve for the risk-free rate">
          <option value="">Choose a curve</option>
          {curves.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name || 'Untitled curve'}
              {c.asOf ? ` (${c.asOf})` : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="field narrow">
        <span>Tenor, years</span>
        <input aria-label="Tenor in years" inputMode="decimal" value={years} onChange={(e) => setYears(e.target.value)} />
      </label>
      <button
        type="button"
        className="btn small"
        disabled={!curve || reading === null}
        onClick={() => {
          if (!curve) return;
          const r = rfFromCurve(curve, y);
          if (r) onApply(r);
        }}
      >
        Use this rate
      </button>
      <span className="muted small-text">{!curve ? '' : reading === null ? 'That tenor is outside the curve.' : `Reads ${fmtCalc('pct2', reading)}`}</span>
    </div>
  );
}

function DcfTables({ analysis, result, unit }: { company: Company; analysis: Analysis; result: ReturnType<typeof runValuation>; unit: string }) {
  const v = result.values;
  const show = (k: string) => fmtCalc(V_CALC_BY_KEY[k].fmt, v[k]);
  const li = result.yearIndex;
  const netDebt = li >= 0 ? (analysis.metrics.net_debt?.[li] ?? null) : null;
  const latestYear = li >= 0 ? analysis.years[li] : null;
  const blockLabel = (block: string) => V_CALCS.find((c) => c.grid?.block === block)!.label.replace(/, (latest year|year \d)$/, '');
  const cell = (block: string, t: number): string => {
    const c = V_CALC_BY_KEY[`${block}_${t}`];
    if (!c) return '';
    const x = v[c.key];
    if (block === 'df') return x === null ? 'n.m.' : x.toFixed(4);
    return fmtCalc(c.fmt, x);
  };
  const hasShares = result.inputs.shares !== null && result.inputs.shares > 0;
  const idx = [0, 1, 2, 3, 4];

  const grid = (prefix: 'se' | 'sp', title: string) => (
    <div className="table-wrap short gap-top">
      <table className="fin credit-table sens" aria-label={title}>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th className="label-col">Discount rate (down), terminal growth (across)</th>
            {idx.map((j) => (
              <th className="num" key={j}>
                {fmtCalc('pct2', v[`sg_${j}`])}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {idx.map((i) => (
            <tr key={i}>
              <td className="label">{fmtCalc('pct2', v[`sw_${i}`])}</td>
              {idx.map((j) => (
                <td className={'num' + (i === 2 && j === 2 ? ' base-cell' : '')} key={j}>
                  {fmtCalc('money', v[`${prefix}_${i}_${j}`])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="assessment p5">
      <section className="panel">
        <h3>1. Forecast cash flows</h3>
        <p className="sub">
          Amounts in {unit}. Free cash flow to the firm is EBIT after tax, plus depreciation, less capex and the increase in working capital. Cash flows are taken at year end and discounted to the end of {latestYear ?? 'the latest year'}.
        </p>
        <div className="table-wrap short">
          <table className="fin credit-table">
            <thead>
              <tr>
                <th className="label-col">Line</th>
                <th className="num">Latest actual</th>
                {[1, 2, 3, 4, 5].map((t) => (
                  <th className="num" key={t}>
                    Year {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {FORECAST_BLOCKS.map((b) => (
                <tr key={b} className={b === 'fcff' ? 'total' : ''}>
                  <td className="label">{blockLabel(b)}</td>
                  {[0, 1, 2, 3, 4, 5].map((t) => (
                    <td className="num" key={t}>
                      {cell(b, t)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h3>2. From cash flows to equity value</h3>
        <div className="table-wrap short">
          <table className="fin credit-table">
            <tbody>
              <tr>
                <td className="label">Present value of the five forecast years</td>
                <td className="num">{show('sum_pv')}</td>
              </tr>
              <tr>
                <td className="label">Terminal value at the end of year 5</td>
                <td className="num">{show('tv')}</td>
              </tr>
              <tr>
                <td className="label">Present value of the terminal value</td>
                <td className="num">{show('pv_tv')}</td>
              </tr>
              <tr className="total">
                <td className="label">Enterprise value</td>
                <td className="num">{show('ev')}</td>
              </tr>
              <tr>
                <td className="label">Less net debt, {latestYear ?? 'latest year'}</td>
                <td className="num">{fmtCalc('money', netDebt)}</td>
              </tr>
              <tr>
                <td className="label">Less other claims</td>
                <td className="num">{show('claims')}</td>
              </tr>
              <tr>
                <td className="label">Plus non-operating assets</td>
                <td className="num">{show('xassets')}</td>
              </tr>
              <tr className="total">
                <td className="label">Equity value</td>
                <td className="num">{show('eq_value')}</td>
              </tr>
              <tr>
                <td className="label">Equity value per share</td>
                <td className="num">{show('per_share')}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <dl className="facts gap-top">
          <div>
            <dt>Terminal value share of enterprise value</dt>
            <dd>{show('tv_share')}</dd>
          </div>
          <div>
            <dt>Exit multiple implied by the terminal value</dt>
            <dd>{show('tv_mult')} year 5 EBITDA</dd>
          </div>
          <div>
            <dt>Enterprise value to EBITDA, latest year</dt>
            <dd>{show('ev_ebitda_dcf')}</dd>
          </div>
        </dl>
      </section>

      <section className="panel">
        <h3>3. Sensitivity</h3>
        <p className="sub">The middle cell is the base case. The steps between rows and columns are set on the Parameters tab. A cell shows n.m. where the discount rate is not above terminal growth.</p>
        {grid('se', `Equity value (${unit})`)}
        {hasShares ? grid('sp', `Equity value per share (${unit.split(' ')[0]})`) : <p className="muted small-text gap-top">Enter the shares in issue to see the value per share grid.</p>}
      </section>

      <section className="panel">
        <h3>4. Return on capital and market measures</h3>
        <dl className="facts">
          <div>
            <dt>Return on invested capital, after tax</dt>
            <dd>{show('roic_post')}</dd>
          </div>
          <div>
            <dt>Less the discount rate</dt>
            <dd>{show('roic_spread')}</dd>
          </div>
          <div>
            <dt>Free cash flow yield, latest year</dt>
            <dd>{show('fcf_yield')}</dd>
          </div>
          <div>
            <dt>Free cash flow yield, three year average</dt>
            <dd>{show('fcf_yield_avg')}</dd>
          </div>
          <div>
            <dt>Dividend yield</dt>
            <dd>{show('div_yield')}</dd>
          </div>
          <div>
            <dt>Price to earnings</dt>
            <dd>{show('pe')}</dd>
          </div>
          <div>
            <dt>Price to book</dt>
            <dd>{show('pb')}</dd>
          </div>
          <div>
            <dt>Enterprise value to EBITDA at market</dt>
            <dd>{show('ev_ebitda_mkt')}</dd>
          </div>
        </dl>
      </section>

      <section className="panel">
        <h3>5. Checks</h3>
        <ul className="check-strip" aria-label="DCF checks">
          {V_CHECKS.map((k) => (
            <li key={k}>
              <PassMark v={v[k]} /> <span>{V_CALC_BY_KEY[k].label}</span>
            </li>
          ))}
        </ul>
        <p className="muted small-text">A check that cannot be tested yet is shown as not tested and is not counted as a failure.</p>
      </section>
    </div>
  );
}
