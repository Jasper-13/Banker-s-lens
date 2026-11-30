import { useMemo, useState } from 'react';
import { exampleFixedIncome, EXAMPLE_NOTE } from '../fixedincome/examples';
import { CURVE_STALE_DAYS, MAX_CURVE_POINTS, curveIssues, emptyCurve, type Curve } from '../fixedincome/curve';
import { DAY_COUNTS } from '../fixedincome/daycount';
import {
  INSTRUMENT_TYPES,
  TYPE_DEFAULTS,
  TYPE_LABEL,
  isBill,
  newInstrument,
  quoteKinds,
  runInstrument,
  type BillQuote,
  type BondQuote,
  type BillRun,
  type BondRun,
  type FixedIncomeState,
  type Instrument,
  type InstrumentType,
  type RunResult,
} from '../fixedincome/instrument';
import { FREQUENCIES, type Frequency } from '../fixedincome/bond';
import { YEAR_BASES, type YearBasis } from '../fixedincome/tbill';
import { fmtMoney } from '../engine/format';
import { todayIso } from '../macro/indicators';
import { NumberBox } from './credit/widgets';

interface Props {
  state: FixedIncomeState;
  onChange: (next: FixedIncomeState) => void;
  onExcel: (inst: Instrument, curves: Curve[]) => void;
}

const pct = (v: number | null | undefined, d = 3) => (v === null || v === undefined || !Number.isFinite(v) ? 'n.m.' : `${(v * 100).toFixed(d)}%`);
const num = (v: number | null | undefined, d = 4) => (v === null || v === undefined || !Number.isFinite(v) ? 'n.m.' : v.toFixed(d));
const money = (v: number | null | undefined, cur: string) => (v === null || v === undefined || !Number.isFinite(v) ? 'n.m.' : `${cur} ${fmtMoney(v, 2)}`);
const FREQ_LABEL: Record<Frequency, string> = { 1: 'Annual', 2: 'Semiannual', 4: 'Quarterly' };

/** The quote expressed in another kind, so switching the kind keeps the same instrument. */
function convertedQuote(run: BondRun | BillRun | null, kind: string): number | null {
  if (!run) return null;
  if (run.kind === 'bond') return kind === 'yield' ? run.yield : kind === 'clean' ? run.clean : kind === 'dirty' ? run.dirty : null;
  return kind === 'discount' ? run.discount : kind === 'price' ? run.price : kind === 'yield' ? run.yield : null;
}

export function FixedIncomeView({ state, onChange, onExcel }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [newType, setNewType] = useState<InstrumentType>('fgn');
  const today = todayIso();
  const inst = state.instruments.find((i) => i.id === selected) ?? state.instruments[0] ?? null;
  const result: RunResult | null = useMemo(() => (inst ? runInstrument(inst, state.curves) : null), [inst, state.curves]);
  const hasExamples = state.instruments.some((i) => i.notes === EXAMPLE_NOTE);

  function patch(p: Partial<Instrument>) {
    if (!inst) return;
    onChange({ ...state, instruments: state.instruments.map((i) => (i.id === inst.id ? { ...i, ...p } : i)) });
  }

  function addInstrument() {
    const i = newInstrument(newType, today);
    onChange({ ...state, instruments: [...state.instruments, i] });
    setSelected(i.id);
  }

  function loadExamples() {
    const ex = exampleFixedIncome();
    const haveCurve = new Set(state.curves.map((c) => c.id));
    onChange({ instruments: [...state.instruments, ...ex.instruments], curves: [...state.curves, ...ex.curves.filter((c) => !haveCurve.has(c.id))] });
    setSelected(ex.instruments[0].id);
  }

  function removeInstrument() {
    if (!inst) return;
    if (!window.confirm(`Delete "${inst.name}"? This cannot be undone unless you have a backup.`)) return;
    onChange({ ...state, instruments: state.instruments.filter((i) => i.id !== inst.id) });
    setSelected(null);
  }

  function changeType(type: InstrumentType) {
    if (!inst) return;
    const wasBill = isBill(inst);
    const nowBill = type === 'tbill';
    if (wasBill === nowBill) return patch({ type });
    const d = TYPE_DEFAULTS[type];
    patch({
      type,
      currency: d.currency,
      frequency: d.frequency,
      dayCount: d.dayCount,
      coupon: nowBill ? null : 0,
      quoteKind: nowBill ? 'discount' : 'yield',
      quote: null,
    });
  }

  function changeQuoteKind(kind: string) {
    if (!inst) return;
    const run = result && result.ok ? result.run : null;
    patch({ quoteKind: kind as BondQuote | BillQuote, quote: convertedQuote(run, kind) });
  }

  function resetConventions() {
    if (!inst) return;
    const d = TYPE_DEFAULTS[inst.type];
    patch({ currency: d.currency, frequency: d.frequency, dayCount: d.dayCount, yearBasis: 365 });
  }

  return (
    <div className="params">
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Fixed income</h2>
            <p className="sub">
              Price and yield for bonds and Treasury bills, with accrued interest, duration, convexity, DV01 and the spread to a benchmark curve you enter. Enter a yield or a price and the app works out the other.
              Nothing is pre-filled. Conventions start from common market practice for each type and are analyst assumptions: confirm them against the term sheet.
            </p>
          </div>
          <div className="btn-row">
            <select aria-label="Type of new instrument" value={newType} onChange={(e) => setNewType(e.target.value as InstrumentType)}>
              {INSTRUMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
            <button type="button" className="btn primary" onClick={addInstrument}>
              + New instrument
            </button>
            <button type="button" className="btn" onClick={loadExamples} disabled={hasExamples} title="Adds three fictional instruments and a fictional curve">
              Load examples
            </button>
          </div>
        </div>
        {state.instruments.length === 0 && <p className="banner info">No instruments yet. Add one, or load the fictional examples to see how it works.</p>}
        {state.instruments.length > 0 && (
          <nav className="tabs sub-tabs" role="tablist" aria-label="Instruments">
            {state.instruments.map((i) => (
              <button key={i.id} role="tab" aria-selected={inst?.id === i.id} className={'tab' + (inst?.id === i.id ? ' active' : '')} onClick={() => setSelected(i.id)}>
                {i.name || 'Untitled'}
              </button>
            ))}
          </nav>
        )}
      </section>

      {inst && (
        <>
          <section className="panel" aria-label="Instrument inputs">
            <div className="panel-head">
              <h3>Inputs</h3>
              <div className="btn-row">
                <button type="button" className="btn" onClick={() => onExcel(inst, state.curves)}>
                  Download Excel
                </button>
                <button type="button" className="btn" onClick={removeInstrument}>
                  Delete
                </button>
              </div>
            </div>
            <div className="fi-grid">
              <label className="field">
                <span>Name</span>
                <input value={inst.name} maxLength={80} onChange={(e) => patch({ name: e.target.value })} />
              </label>
              <label className="field">
                <span>Type</span>
                <select value={inst.type} onChange={(e) => changeType(e.target.value as InstrumentType)}>
                  {INSTRUMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field narrow">
                <span>Currency</span>
                <input value={inst.currency} maxLength={4} onChange={(e) => patch({ currency: e.target.value.toUpperCase().slice(0, 4) })} />
              </label>
              <label className="field">
                <span>Settlement date</span>
                <input type="date" aria-label="Settlement date" value={inst.settlement} onChange={(e) => patch({ settlement: e.target.value })} />
              </label>
              <label className="field">
                <span>Maturity date</span>
                <input type="date" aria-label="Maturity date" value={inst.maturity} onChange={(e) => patch({ maturity: e.target.value })} />
              </label>
              <div className="field">
                <span>Face amount held</span>
                <NumberBox label="Face amount held" unit="money" value={inst.nominal} suffix={inst.currency} onCommit={(v) => patch({ nominal: v !== null && v >= 0 ? v : null })} />
              </div>
              {!isBill(inst) && (
                <>
                  <div className="field">
                    <span>Coupon rate</span>
                    <NumberBox label="Coupon rate" unit="pct" suffix="%" value={inst.coupon} onCommit={(v) => patch({ coupon: v !== null && v >= 0 && v <= 1 ? v : inst.coupon })} />
                  </div>
                  <label className="field">
                    <span>Coupons per year</span>
                    <select aria-label="Coupons per year" value={inst.frequency} onChange={(e) => patch({ frequency: Number(e.target.value) as Frequency })}>
                      {FREQUENCIES.map((f) => (
                        <option key={f} value={f}>
                          {FREQ_LABEL[f]} ({f})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Day count</span>
                    <select aria-label="Day count" value={inst.dayCount} onChange={(e) => patch({ dayCount: e.target.value as Instrument['dayCount'] })}>
                      {DAY_COUNTS.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              {isBill(inst) && (
                <label className="field">
                  <span>Days in the year for rates</span>
                  <select aria-label="Days in the year" value={inst.yearBasis} onChange={(e) => patch({ yearBasis: Number(e.target.value) as YearBasis })}>
                    {YEAR_BASES.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="field">
                <span>Quote given as</span>
                <select aria-label="Quote given as" value={inst.quoteKind} onChange={(e) => changeQuoteKind(e.target.value)}>
                  {quoteKinds(inst.type).map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="field">
                <span>Quote</span>
                <NumberBox
                  label="Quote"
                  unit={inst.quoteKind === 'clean' || inst.quoteKind === 'dirty' || inst.quoteKind === 'price' ? 'plain' : 'pct'}
                  suffix={inst.quoteKind === 'clean' || inst.quoteKind === 'dirty' || inst.quoteKind === 'price' ? 'per 100' : '%'}
                  value={inst.quote}
                  onCommit={(v) => patch({ quote: v })}
                />
              </div>
              <label className="field">
                <span>Benchmark curve</span>
                <select aria-label="Benchmark curve" value={inst.curveId ?? ''} onChange={(e) => patch({ curveId: e.target.value || null })}>
                  <option value="">None</option>
                  {state.curves.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name || 'Untitled curve'}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="small-text muted gap-top">
              <button type="button" className="link-btn" onClick={resetConventions}>
                Reset conventions to the {TYPE_LABEL[inst.type].toLowerCase()} defaults
              </button>{' '}
              (currency, coupon frequency, day count). Prices are per 100 of face value and redemption is at 100. Coupon dates run back from maturity in regular periods.
            </p>
            <label className="field gap-top">
              <span>Notes</span>
              <textarea rows={2} value={inst.notes} maxLength={2000} onChange={(e) => patch({ notes: e.target.value })} placeholder="Source of the quote, issue, anything you want to remember." />
            </label>
          </section>

          {result && !result.ok && (
            <section className="panel" aria-label="Results">
              <p className="banner info" role="status">
                {result.error}
              </p>
            </section>
          )}
          {result && result.ok && result.run.kind === 'bond' && <BondResults inst={inst} run={result.run} />}
          {result && result.ok && result.run.kind === 'bill' && <BillResults inst={inst} run={result.run} />}
        </>
      )}

      <CurvesPanel curves={state.curves} onChange={(curves) => onChange({ ...state, curves })} today={today} />
    </div>
  );
}

function Kpi({ label, value, sub, title }: { label: string; value: string; sub?: string; title?: string }) {
  return (
    <div className="kpi" title={title}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub muted">{sub}</div>}
    </div>
  );
}

function SpreadKpi({ spread }: { spread: BondRun['spread'] }) {
  if (!spread) return null;
  return <Kpi label="Spread to curve" value={spread.bps === null ? 'n.m.' : `${spread.bps.toFixed(1)} bp`} sub={spread.bps === null ? spread.note : `${spread.curveName} at ${pct(spread.benchmark, 3)}`} title="Instrument yield less the curve yield at the remaining life" />;
}

function BondResults({ inst, run }: { inst: Instrument; run: BondRun }) {
  const cur = inst.currency;
  return (
    <>
      <section className="panel summary" aria-label="Results">
        <div className="panel-head">
          <div>
            <h3>Results</h3>
            <p className="sub">
              Settlement {run.terms.settlement}, {run.years.toFixed(2)} years to maturity, {run.acc.n} coupon{run.acc.n === 1 ? '' : 's'} left. Yields are nominal annual rates compounded {FREQ_LABEL[run.terms.frequency].toLowerCase()}ly.
            </p>
          </div>
        </div>
        <div className="kpis">
          <Kpi label="Clean price" value={num(run.clean)} sub="per 100" />
          <Kpi label="Dirty price" value={num(run.dirty)} sub={`accrued ${num(run.accrued)}`} />
          <Kpi label="Yield" value={pct(run.yield)} sub={`effective annual ${pct(run.effectiveYield)}`} title="Yield to maturity, nominal annual, compounded at the coupon frequency" />
          <Kpi label="Modified duration" value={num(run.risk.modified, 3)} sub={`Macaulay ${num(run.risk.macaulay, 3)} years`} />
          <Kpi label="Convexity" value={num(run.risk.convexity, 3)} sub="years squared" />
          <Kpi label="DV01" value={num(run.risk.dv01, 5)} sub={run.position ? `position ${money(run.position.dv01, cur)}` : 'per 100, +1 basis point'} title="Fall in price for a one basis point rise in yield" />
          <SpreadKpi spread={run.spread} />
        </div>
      </section>

      <section className="panel" aria-label="Details">
        <h3>Details</h3>
        <dl className="facts">
          <div>
            <dt>Previous coupon date</dt>
            <dd>{run.acc.pcd}</dd>
          </div>
          <div>
            <dt>Next coupon date</dt>
            <dd>{run.acc.ncd}</dd>
          </div>
          <div>
            <dt>Days accrued, period, to next coupon</dt>
            <dd>
              {run.acc.A}, {run.acc.E}, {run.acc.DSC}
            </dd>
          </div>
          <div>
            <dt>Coupon per period, per 100</dt>
            <dd>{num(run.acc.c)}</dd>
          </div>
          <div>
            <dt>Current yield</dt>
            <dd>{pct(run.currentYield)}</dd>
          </div>
          {run.position && (
            <>
              <div>
                <dt>Market value, dirty</dt>
                <dd>{money(run.position.value, cur)}</dd>
              </div>
              <div>
                <dt>Accrued interest</dt>
                <dd>{money(run.position.accruedAmount, cur)}</dd>
              </div>
            </>
          )}
        </dl>
        {run.acc.n === 1 && <p className="small-text muted gap-top">One coupon is left, so the price uses simple interest for the last period, as Excel PRICE does.</p>}
      </section>

      <section className="panel" aria-label="Price sensitivity">
        <h3>Price sensitivity to a parallel move in yield</h3>
        <p className="sub">Exact clean price at each yield, against the estimate from modified duration alone and from duration with convexity. The estimates start from the dirty price. Changes are per 100 of face value.</p>
        <div className="table-wrap short">
          <table className="fin credit-table">
            <thead>
              <tr>
                <th className="label-col">Shift</th>
                <th className="num">Yield</th>
                <th className="num">Clean price</th>
                <th className="num">Exact change</th>
                <th className="num">Duration estimate</th>
                <th className="num">With convexity</th>
              </tr>
            </thead>
            <tbody>
              {run.shifts.map((s) => (
                <tr key={s.bp}>
                  <td className="label">{s.bp > 0 ? `+${s.bp}` : s.bp} bp</td>
                  <td className="num">{pct(s.yield)}</td>
                  <td className="num">{num(s.clean)}</td>
                  <td className="num">{num(s.change)}</td>
                  <td className="num">{num(s.byDuration)}</td>
                  <td className="num">{num(s.byConvexity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel" aria-label="Cash flows">
        <details>
          <summary>Cash flows still to be paid ({run.flows.length})</summary>
          <div className="table-wrap short gap-top">
            <table className="fin credit-table">
              <thead>
                <tr>
                  <th className="label-col">No.</th>
                  <th>Date</th>
                  <th className="num">Periods from settlement</th>
                  <th className="num">Cash flow per 100</th>
                </tr>
              </thead>
              <tbody>
                {run.flows.map((f) => (
                  <tr key={f.index}>
                    <td className="label">{f.index}</td>
                    <td>{f.date}</td>
                    <td className="num">{num(f.t, 4)}</td>
                    <td className="num">{num(f.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </>
  );
}

function BillResults({ inst, run }: { inst: Instrument; run: BillRun }) {
  const cur = inst.currency;
  return (
    <>
      <section className="panel summary" aria-label="Results">
        <div className="panel-head">
          <div>
            <h3>Results</h3>
            <p className="sub">
              {run.days} days to maturity on a {run.terms.yearBasis} day year. The discount rate is simple interest on the face value. The true yield is simple interest on the price paid.
            </p>
          </div>
        </div>
        <div className="kpis">
          <Kpi label="Price" value={num(run.price)} sub="per 100" />
          <Kpi label="Discount rate" value={pct(run.discount)} />
          <Kpi label="True yield" value={pct(run.yield)} sub={`effective annual ${pct(run.effectiveYield)}`} title="Simple interest on the price paid, on the year basis you chose" />
          <Kpi label="Modified duration" value={num(run.risk.modified, 4)} sub={`Macaulay ${num(run.risk.macaulay, 4)} years`} />
          <Kpi label="Convexity" value={num(run.risk.convexity, 4)} sub="years squared" />
          <Kpi label="DV01" value={num(run.risk.dv01, 5)} sub={run.position ? `position ${money(run.position.dv01, cur)}` : 'per 100, +1 basis point'} />
          <SpreadKpi spread={run.spread} />
        </div>
        {run.position && (
          <dl className="facts gap-top">
            <div>
              <dt>Cost of the position</dt>
              <dd>{money(run.position.cost, cur)}</dd>
            </div>
            <div>
              <dt>Interest earned if held to maturity</dt>
              <dd>{money(run.position.interest, cur)}</dd>
            </div>
          </dl>
        )}
      </section>
    </>
  );
}

function CurvesPanel({ curves, onChange, today }: { curves: Curve[]; onChange: (c: Curve[]) => void; today: string }) {
  const update = (id: string, p: Partial<Curve>) => onChange(curves.map((c) => (c.id === id ? { ...c, ...p } : c)));
  return (
    <section className="panel" aria-label="Benchmark curves">
      <div className="panel-head">
        <div>
          <h3>Benchmark curves</h3>
          <p className="sub">
            Type in a sovereign curve, for example the FGN curve or the US Treasury curve, with its source and date. The spread is the instrument yield less the curve yield at its remaining life, found by straight line interpolation. It is blank outside the first and last point.
            Enter curve yields on the same basis as the instrument yield. A curve older than {CURVE_STALE_DAYS} days is shown as stale.
          </p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => onChange([...curves, emptyCurve()])}>
            + New curve
          </button>
        </div>
      </div>
      {curves.length === 0 && <p className="small-text muted">No curves yet.</p>}
      {curves.map((c) => {
        const issues = curveIssues(c, today);
        return (
          <div key={c.id} className="curve-box" role="group" aria-label={`Curve ${c.name}`}>
            <div className="fi-grid">
              <label className="field">
                <span>Name</span>
                <input value={c.name} maxLength={80} onChange={(e) => update(c.id, { name: e.target.value })} aria-label="Curve name" />
              </label>
              <label className="field">
                <span>As of</span>
                <input type="date" value={c.asOf} max={today} aria-label="Curve as of date" onChange={(e) => update(c.id, { asOf: e.target.value })} />
              </label>
              <label className="field wide">
                <span>Source</span>
                <input value={c.source} maxLength={300} placeholder="Where the numbers come from" aria-label="Curve source" onChange={(e) => update(c.id, { source: e.target.value })} />
              </label>
            </div>
            <div className="table-wrap short gap-top">
              <table className="fin credit-table">
                <thead>
                  <tr>
                    <th className="label-col">Years to maturity</th>
                    <th className="num">Yield</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {c.points.map((p, i) => (
                    <tr key={i}>
                      <td className="cell-edit">
                        <NumberBox label={`${c.name} point ${i + 1} years`} unit="plain" value={p.years} onCommit={(v) => update(c.id, { points: c.points.map((q, j) => (j === i ? { ...q, years: v !== null && v > 0 && v <= 100 ? v : null } : q)) })} />
                      </td>
                      <td className="cell-edit">
                        <NumberBox label={`${c.name} point ${i + 1} yield`} unit="pct" suffix="%" value={p.yield} onCommit={(v) => update(c.id, { points: c.points.map((q, j) => (j === i ? { ...q, yield: v } : q)) })} />
                      </td>
                      <td className="cell-edit">
                        <button type="button" className="icon-btn" aria-label={`Remove point ${i + 1}`} onClick={() => update(c.id, { points: c.points.filter((_, j) => j !== i) })}>
                          &times;
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="btn-row gap-top">
              <button type="button" className="btn" disabled={c.points.length >= MAX_CURVE_POINTS} onClick={() => update(c.id, { points: [...c.points, { years: null, yield: null }] })}>
                + Add point
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  if (window.confirm(`Delete the curve "${c.name}"? Instruments that use it will show no spread.`)) onChange(curves.filter((x) => x.id !== c.id));
                }}
              >
                Delete curve
              </button>
              {issues.map((t) => (
                <span key={t} className="tag warn">
                  {t}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
