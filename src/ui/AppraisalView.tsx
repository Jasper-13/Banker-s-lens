import { useMemo, useState } from 'react';
import type { Analysis, AppraisalData, Company } from '../engine/types';
import { fmtMoney } from '../engine/format';
import { A_BY_KEY, A_TEXT, A_TEXT_LABEL, EXIT_DCF, EXIT_MULTIPLE, EXIT_TYPED, H_SRC_KE, H_SRC_WACC, sanitizeAppraisal, resolveAppraisal, type AInputDef, type ATextKey } from '../appraisal/inputs';
import { BILL_TENORS } from '../appraisal/bills';
import { flowsFromDcf, runAppraisal } from '../appraisal/run';
import { equityBuild, valuationContext } from '../appraisal/views';
import { N_PROJ } from '../valuation/inputs';
import { effective, INDICATOR_BY_KEY, isIsoDate, todayIso, type MacroState } from '../macro/indicators';
import type { ParamOverrides } from '../credit/params';
import { runValuation } from '../valuation/run';
import { NumberBox, TextBox } from './credit/widgets';

interface Props {
  company: Company;
  analysis: Analysis;
  overrides: ParamOverrides;
  macro: MacroState;
  onCompany: (fn: (c: Company) => Company) => void;
}

type Sub = 'business' | 'equity' | 'project' | 'bills';
const pct = (x: number | null, d = 1) => (x === null || !Number.isFinite(x) ? 'n.m.' : `${(x * 100).toFixed(d)}%`);
const money = (x: number | null, d = 0) => (x === null || !Number.isFinite(x) ? 'n.m.' : fmtMoney(x, d));
const yrs = (x: number | null) => (x === null ? 'Not within the years' : `${x.toFixed(1)} years`);

export function AppraisalView({ company, analysis, overrides, macro, onCompany }: Props) {
  const [sub, setSub] = useState<Sub>('business');
  const [note, setNote] = useState<string | null>(null);
  const today = todayIso();
  const data = company.appraisal;
  const inp = useMemo(() => resolveAppraisal(data), [data]);
  const macroEff = useMemo(() => effective(INDICATOR_BY_KEY.tbill_364, macro.tbill_364, today), [macro, today]);
  const vctx = useMemo(() => valuationContext(company, analysis, overrides), [company, analysis, overrides]);
  const res = useMemo(() => runAppraisal(data, macroEff, today, { wacc: vctx.wacc, ke: vctx.ke }), [data, macroEff, today, vctx]);
  const eq = useMemo(() => equityBuild(inp, vctx), [inp, vctx]);
  const unit = `${company.currency} ${company.unit}`;
  const empty: AppraisalData = { v: {}, flows: {}, text: {} };

  function commit(fn: (cur: AppraisalData) => AppraisalData) {
    onCompany((c) => {
      const cur = c.appraisal ?? empty;
      const merged = sanitizeAppraisal(fn({ v: { ...cur.v }, flows: { ...cur.flows }, text: { ...cur.text } }));
      const next = { ...c };
      if (merged) next.appraisal = merged;
      else delete next.appraisal;
      return next;
    });
  }
  const setNum = (key: string, value: number | null) =>
    commit((d) => {
      if (value === null) delete d.v[key];
      else d.v[key] = value;
      return d;
    });
  const setFlow = (t: number, value: number | null) =>
    commit((d) => {
      if (value === null) delete d.flows[String(t)];
      else d.flows[String(t)] = value;
      return d;
    });
  const setText = (key: ATextKey, value: string) =>
    commit((d) => {
      if (value.trim() === '') delete d.text[key];
      else d.text[key] = value;
      return d;
    });

  function fillFromDcf() {
    const has = Object.keys(data?.flows ?? {}).length > 0;
    if (has && !window.confirm(`Replace the cash flows in the table with the DCF firm view? The money paid is the enterprise value at market, then the ${N_PROJ} free cash flows, and the terminal value is added to year ${N_PROJ}. The years in the table are set to ${N_PROJ}.`)) return;
    const values = runValuation(company, analysis, overrides).values;
    const { flows, missing } = flowsFromDcf(values);
    commit((d) => ({ ...d, flows, v: { ...d.v, horizon: N_PROJ } }));
    setNote(missing.length ? `Filled what the Valuation tab can give. Still missing: ${missing.join('; ')}. Enter those by hand.` : 'Filled from the Valuation tab. Review every number: they are your own forecast assumptions, and the price paid is the market enterprise value.');
  }

  function useEquityFlows() {
    const has = Object.keys(data?.flows ?? {}).length > 0;
    if (has && !window.confirm(`Replace the cash flows in the table with the equity view? The years in the table are set to ${eq.horizon}.`)) return;
    commit((d) => ({ ...d, flows: { ...eq.flows }, v: { ...d.v, horizon: eq.horizon } }));
    setNote(eq.missing.length ? `Filled what the inputs can give. Still missing: ${eq.missing.join('; ')}.` : 'The cash flow table now holds the equity view. Review every number: the dividends and the sale value are your own assumptions.');
  }

  function control(def: AInputDef) {
    const v = inp[def.key];
    if (def.key === 'b_tenor')
      return (
        <select aria-label={def.label} value={v ?? ''} onChange={(e) => setNum(def.key, e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">Not set (364)</option>
          {BILL_TENORS.map((t) => (
            <option key={t} value={t}>{t} days</option>
          ))}
        </select>
      );
    if (def.key === 'b_basis')
      return (
        <select aria-label={def.label} value={v ?? ''} onChange={(e) => setNum(def.key, e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">Not set (discount rate)</option>
          <option value="0">Discount rate</option>
          <option value="1">True yield</option>
        </select>
      );
    if (def.key === 'h_src')
      return (
        <select aria-label={def.label} value={v ?? ''} onChange={(e) => setNum(def.key, e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">Not set (typed, or Treasury bills plus premium)</option>
          <option value={H_SRC_WACC}>Discount rate on the Valuation tab</option>
          <option value={H_SRC_KE}>Cost of equity on the Valuation tab</option>
        </select>
      );
    if (def.key === 'e_exit_basis')
      return (
        <select aria-label={def.label} value={v ?? ''} onChange={(e) => setNum(def.key, e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">Not set (not sold in the years shown)</option>
          <option value={EXIT_TYPED}>A value typed in</option>
          <option value={EXIT_MULTIPLE}>A multiple of forecast EBITDA</option>
          <option value={EXIT_DCF}>The DCF value at that year</option>
        </select>
      );
    if (def.kind === 'pct') return <NumberBox label={def.label} value={v} unit="pct" suffix="%" onCommit={(x) => setNum(def.key, x)} />;
    if (def.kind === 'money') return <NumberBox label={def.label} value={v} unit="money" suffix={company.currency} onCommit={(x) => setNum(def.key, x)} />;
    return <NumberBox label={def.label} value={v} unit="plain" onCommit={(x) => setNum(def.key, x)} />;
  }
  const row = (key: string) => {
    const def = A_BY_KEY[key];
    return (
      <div className="credit-row" key={key}>
        <div className="credit-label">
          <span>{def.label}</span>
          {def.hint && <small className="muted">{def.hint}</small>}
        </div>
        <div className="credit-control">{control(def)}</div>
      </div>
    );
  };
  const textRow = (key: ATextKey) => {
    const isDate = key === 'b_asof';
    return (
      <div className="credit-row" key={key}>
        <div className="credit-label"><span>{A_TEXT_LABEL[key]}</span></div>
        <div className="credit-control">
          <TextBox
            label={A_TEXT_LABEL[key]}
            type={isDate ? 'date' : 'text'}
            value={data?.text[key] ?? ''}
            maxLength={isDate ? 10 : 300}
            placeholder={isDate ? undefined : 'Where the number comes from'}
            accept={isDate ? (t) => t === '' || isIsoDate(t) : undefined}
            onCommit={(t) => setText(key, t)}
          />
        </div>
      </div>
    );
  };

  const b = res.bill;
  const rateLine =
    b.mode === 'typed' ? `Typed rate ${pct(b.rate, 2)} (${b.basis === 'yield' ? 'true yield' : 'discount rate'}), ${b.tenor} day bills.` :
    b.mode === 'macro' ? `364-day yield from the Macro tab, ${pct(b.rate, 2)}${b.asOf ? `, as of ${b.asOf}` : ''}. Taken as a true yield; bills are ${b.tenor} days.` :
    'No Treasury bill rate yet. Type one on the Treasury bills tab, or set the 364-day yield on the Macro tab.';

  const HURDLE_FROM: Record<string, string> = {
    typed: 'typed in',
    bills: 'Treasury bill return plus the premium',
    wacc: 'the discount rate on the Valuation tab',
    ke: 'the cost of equity on the Valuation tab',
    none: '',
  };
  // What to say under the IRR figure when there is no gap to show.
  const irrSub = !res.hasFlows
    ? 'Needs cash flows'
    : res.irr?.value == null
      ? 'No single IRR, see the notes'
      : res.spread === null
        ? 'Needs a Treasury bill rate'
        : `${res.spread >= 0 ? '+' : '-'}${(Math.abs(res.spread) * 100).toFixed(2)} points against bills`;

  const flowsPanel = (withDcf: boolean) => (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h3>Cash flows</h3>
          <p className="sub">
            Year 0 is today: the money put in is a negative number. Later years are the cash you expect back. Use the same footing as the Treasury bill return (after tax, in {company.currency}).
          </p>
        </div>
        <div className="btn-row">
          {withDcf && (
            <button type="button" className="btn small" onClick={fillFromDcf} title="Firm view: the market enterprise value as the price paid, then the DCF free cash flows and terminal value.">
              Fill from the DCF
            </button>
          )}
          <button
            type="button"
            className="btn small"
            onClick={() => {
              if (window.confirm('Clear every cash flow in the table?')) commit((d) => ({ ...d, flows: {} }));
            }}
          >
            Clear
          </button>
        </div>
      </div>
      {note && <p className="muted small-text" role="status">{note}</p>}
      {row('horizon')}
      <div className="table-wrap short">
        <table className="fin credit-table" aria-label="Cash flows by year">
          <thead>
            <tr>
              <th scope="col">Year</th>
              <th scope="col" className="num">Cash flow ({unit})</th>
              <th scope="col" className="num">Running total</th>
            </tr>
          </thead>
          <tbody>
            {res.flows.map((f, t) => (
              <tr key={t}>
                <th scope="row">{t === 0 ? 'Year 0 (today)' : `Year ${t}`}</th>
                <td className="num">
                  <NumberBox label={`Cash flow, year ${t}`} value={data?.flows[String(t)] ?? null} unit="money" onCommit={(x) => setFlow(t, x)} />
                </td>
                <td className="num">{money(res.flows.slice(0, t + 1).reduce((a, x) => a + x, 0))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );

  const returnPanel = (
    <section className="panel">
      <h3>Required return and MIRR</h3>
      {['h_src', 'hurdle', 'premium', 'fin', 'reinv'].map(row)}
      <p className="muted small-text">
        {res.hurdle === null ? 'No required return yet.' : `Required return in use: ${pct(res.hurdle, 2)} (${HURDLE_FROM[res.hurdleFrom]}).`}
      </p>
    </section>
  );

  const resultsPanel = res.hasFlows && (
    <section className="panel">
      <h3>Results</h3>
      <div className="table-wrap short">
        <table className="fin credit-table" aria-label="Appraisal results">
          <tbody>
            <tr><th scope="row">IRR</th><td className="num">{res.irr?.value != null ? pct(res.irr.value, 2) : 'n.m.'}</td></tr>
            <tr><th scope="row">IRR less the required return</th><td className="num">{res.spreadHurdle === null ? 'n.m.' : `${res.spreadHurdle >= 0 ? '+' : '-'}${(Math.abs(res.spreadHurdle) * 100).toFixed(2)} points`}</td></tr>
            <tr><th scope="row">IRR after inflation</th><td className="num">{pct(res.irrReal, 2)}</td></tr>
            <tr><th scope="row">MIRR</th><td className="num">{pct(res.mirr, 2)}</td></tr>
            <tr><th scope="row">NPV at the required return</th><td className="num">{money(res.npvHurdle)}</td></tr>
            <tr><th scope="row">Profitability index at the required return</th><td className="num">{res.pi === null ? 'n.m.' : `${res.pi.toFixed(2)}x`}</td></tr>
            <tr><th scope="row">Payback</th><td className="num">{yrs(res.payback)}</td></tr>
            <tr><th scope="row">Discounted payback at the required return</th><td className="num">{res.hurdle === null ? 'n.m.' : yrs(res.paybackDiscounted)}</td></tr>
            <tr><th scope="row">NPV against Treasury bills</th><td className="num">{money(res.npvBills)}</td></tr>
            <tr><th scope="row">Money out, carried to year {res.horizon} at the bill return</th><td className="num">{money(res.wealth?.out ?? null)}</td></tr>
            <tr><th scope="row">Money back, carried to year {res.horizon} at the bill return</th><td className="num">{money(res.wealth?.back ?? null)}</td></tr>
            <tr><th scope="row">How far every inflow can fall before the business only matches bills</th><td className="num">{res.cushion === null ? 'n.m.' : pct(res.cushion, 1)}</td></tr>
            <tr><th scope="row">Year {res.horizon} cash flow needed to match bills (entered: {money(res.finalFlow)})</th><td className="num">{money(res.requiredFinal)}</td></tr>
          </tbody>
        </table>
      </div>
      {res.profile.length > 0 && (
        <>
          <h3 className="gap-top">NPV at other discount rates</h3>
          <div className="table-wrap short">
            <table className="fin credit-table" aria-label="NPV at other rates">
              <thead>
                <tr>
                  <th scope="col">Discount rate</th>
                  <th scope="col" className="num">NPV ({unit})</th>
                </tr>
              </thead>
              <tbody>
                {res.profile.map((p) => (
                  <tr key={p.rate}>
                    <th scope="row">{pct(p.rate, 2)}{res.hurdle !== null && Math.abs(p.rate - res.hurdle) < 1e-12 ? ' (required return)' : ''}</th>
                    <td className="num">{money(p.npv)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );

  const equityPanel = (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h3>Buying shares</h3>
          <p className="sub">
            The cash flows of owning the shares: the price paid in year 0, the dividends received, and the value when they are sold. The cost of equity is the usual required return for shares. Dividends and the sale value are your assumptions, and dividends are taken before any tax on them.
          </p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn small" onClick={useEquityFlows} disabled={Object.keys(eq.flows).length === 0}>
            Use these in the cash flow table
          </button>
        </div>
      </div>
      {note && <p className="muted small-text" role="status">{note}</p>}
      {['e_price', 'e_div', 'e_div_g', 'e_exit_year', 'e_exit_basis'].map(row)}
      {inp.e_exit_basis === EXIT_TYPED && row('e_exit_value')}
      {inp.e_exit_basis === EXIT_MULTIPLE && row('e_exit_mult')}
      <div className="table-wrap short">
        <table className="fin credit-table" aria-label="Equity cash flows">
          <thead>
            <tr>
              <th scope="col">Year</th>
              <th scope="col" className="num">Cash flow ({unit})</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: eq.horizon + 1 }, (_, t) => (
              <tr key={t}>
                <th scope="row">{t === 0 ? 'Year 0 (today)' : `Year ${t}`}</th>
                <td className="num">{money(eq.flows[String(t)] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {eq.exitValue !== null && <p className="muted small-text">Sale value in year {eq.horizon}: {money(eq.exitValue)} {company.currency}.</p>}
      {eq.missing.length > 0 && <p className="banner warn" role="status">Still needed: {eq.missing.join('; ')}.</p>}
      {eq.notes.length > 0 && (
        <ul className="plain-list">
          {eq.notes.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
    </section>
  );

  const projectPanel = (
    <section className="panel">
      <h3>Project cash flows</h3>
      <p className="sub">
        The free cash flows of a project, discounted at the discount rate already on the Valuation tab. Enter the money spent as a negative number in year 0 and the free cash flows the project is expected to produce after it. Use after-tax cash flows before interest, so that they match a discount rate that already includes the cost of debt.
      </p>
      <p className="muted small-text">{vctx.wacc === null ? 'The Valuation tab has no discount rate yet.' : `Discount rate on the Valuation tab: ${pct(vctx.wacc, 2)}.`}</p>
      <div className="btn-row">
        <button type="button" className="btn small" onClick={() => setNum('h_src', H_SRC_WACC)} disabled={inp.h_src === H_SRC_WACC}>
          Use the Valuation tab discount rate as the required return
        </button>
      </div>
    </section>
  );

  return (
    <div className="params">
      <section className="panel summary" aria-label="Appraisal summary">
        <div className="panel-head">
          <div>
            <h2>Business or Treasury bills</h2>
            <p className="sub">
              Tests whether cash flows return more than the same money kept in Treasury bills. The comparison is of figures. It is not advice, and bills carry almost no credit risk while a business does. Amounts are in {unit}.
            </p>
          </div>
        </div>
        <div className="kpis">
          <div className="kpi" title="Compound annual return of rolling Treasury bills over the years in the table, after tax.">
            <div className="kpi-label">Treasury bill return</div>
            <div className="kpi-value">{pct(res.benchmark, 2)}</div>
            <div className="kpi-sub muted">{res.benchmark === null ? 'Needs a rate' : `Real ${pct(res.benchmarkReal, 2)}, after tax`}</div>
          </div>
          <div className="kpi" title="The rate that makes the NPV of the cash flows zero.">
            <div className="kpi-label">IRR</div>
            <div className="kpi-value">{res.irr?.value != null ? pct(res.irr.value, 2) : 'n.m.'}</div>
            <div className="kpi-sub muted">{irrSub}</div>
          </div>
          <div className="kpi" title="Value today of the cash flows, discounted at the Treasury bill return. Above zero means they are worth more than the same money in bills.">
            <div className="kpi-label">NPV against bills</div>
            <div className="kpi-value">{money(res.npvBills)}</div>
            <div className="kpi-sub muted">{unit}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">NPV at required return</div>
            <div className="kpi-value">{money(res.npvHurdle)}</div>
            <div className="kpi-sub muted">{res.hurdle === null ? 'Needs a rate' : `at ${pct(res.hurdle, 2)}`}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">MIRR</div>
            <div className="kpi-value">{pct(res.mirr, 2)}</div>
            <div className="kpi-sub muted">{!res.hasFlows ? 'Needs cash flows' : res.payback === null ? 'Payback not within the years' : `Payback ${yrs(res.payback)}`}</div>
          </div>
        </div>
        {res.lines.length > 0 && (
          <ul className="plain-list gap-top">
            {res.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
        {res.issues.length > 0 && (
          <details className="notes gap-top" open>
            <summary>Read before relying on these figures ({res.issues.length})</summary>
            <ul className="plain-list">
              {res.issues.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <nav className="tabs sub-tabs" role="tablist" aria-label="Appraisal sections">
        {(
          [
            ['business', 'Business cash flows'],
            ['equity', 'Equity view'],
            ['project', 'Project view'],
            ['bills', 'Treasury bills'],
          ] as [Sub, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={sub === id} className={'tab' + (sub === id ? ' active' : '')} onClick={() => setSub(id)}>
            {label}
          </button>
        ))}
      </nav>

      {sub === 'business' && (
        <div className="proposal">
          {flowsPanel(true)}
          {returnPanel}
          {resultsPanel}
        </div>
      )}

      {sub === 'equity' && (
        <div className="proposal">
          {equityPanel}
          {flowsPanel(false)}
          {returnPanel}
          {resultsPanel}
        </div>
      )}

      {sub === 'project' && (
        <div className="proposal">
          {projectPanel}
          {flowsPanel(false)}
          {returnPanel}
          {resultsPanel}
        </div>
      )}

      {sub === 'bills' && (
        <div className="proposal">
          <section className="panel">
            <h3>Treasury bill assumptions</h3>
            <p className="sub">
              The application supplies no rate. Type the latest auction result with its source and date, or set the 364-day yield on the Macro tab. The money is held in bills of one tenor and rolled into a new bill whenever one matures.
            </p>
            {['b_rate', 'b_basis'].map(row)}
            {A_TEXT.map(textRow)}
            {['b_tenor', 'b_drift', 'b_tax', 'b_infl', 'b_amount'].map(row)}
            <p className="muted small-text">{rateLine}</p>
            {b.error && <p className="banner warn" role="status">{b.error}</p>}
          </section>

          {b.result && (
            <section className="panel">
              <h3>What the money is worth in Treasury bills</h3>
              <p className="muted small-text">
                {b.perHundred ? 'Per 100 invested. Type an amount to see money values. ' : `Starting with ${money(b.inputs?.amount ?? null, 2)} ${company.currency}. `}
                First bill: price {b.result.first.price.toFixed(4)} per 100, true yield {pct(b.result.first.yield, 2)}, {pct(b.result.first.effective, 2)} with annual compounding ({pct(b.result.first.effectiveAfterTax, 2)} after tax). Over {res.horizon} year{res.horizon === 1 ? '' : 's'} the money is rolled {b.result.rolls} time{b.result.rolls === 1 ? '' : 's'}.
              </p>
              <div className="table-wrap">
                <table className="fin credit-table" aria-label="Treasury bill value by year">
                  <thead>
                    <tr>
                      <th scope="col">End of year</th>
                      <th scope="col" className="num">Value after tax</th>
                      <th scope="col" className="num">Interest earned to date</th>
                      <th scope="col" className="num">Tax paid to date</th>
                      <th scope="col" className="num">Value in today&apos;s money</th>
                      <th scope="col" className="num">Annual return to date</th>
                      <th scope="col" className="num">Real annual return to date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {b.result.years.map((y) => (
                      <tr key={y.year}>
                        <th scope="row">Year {y.year}</th>
                        <td className="num">{money(y.value, 2)}</td>
                        <td className="num">{money(y.interestGross, 2)}</td>
                        <td className="num">{money(y.taxPaid, 2)}</td>
                        <td className="num">{money(y.real, 2)}</td>
                        <td className="num">{pct(y.cagr, 2)}</td>
                        <td className="num">{pct(y.realCagr, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted small-text">
                Method: a 365 day year; interest on each bill is simple on the price paid; the proceeds, after tax, go into the next bill; a year end that falls inside a bill earns the same yield for the days elapsed. Interest and tax are totals from the start to the end of that year, and the annual returns are compound rates from the start. Real figures divide by inflation compounded each year.
              </p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
