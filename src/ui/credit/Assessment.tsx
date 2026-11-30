import { Fragment } from 'react';
import type { Company } from '../../engine/types';
import { CALCS, CALC_BY_KEY, CALC_GROUPS, N_COLLATERAL, N_QUAL, N_YEARS, SCORE_FACTORS } from '../../credit/defs';
import { formulaText } from '../../credit/describe';
import { fmtCalc } from '../../credit/format';
import type { CreditResult } from '../../credit/run';
import { SCALAR_BY_KEY, TABLE_BY_KEY } from '../../credit/params';
import { PassMark } from './widgets';

interface Props {
  company: Company;
  result: CreditResult;
}

const STAGE_TEXT: Record<number, string> = {
  1: 'Stage 1: performing. 12-month ECL.',
  2: 'Stage 2: significant increase in credit risk. Lifetime ECL.',
  3: 'Stage 3: credit-impaired (default). Lifetime ECL.',
};

export function gradeWord(g: number | null): string {
  if (g === null) return 'n.m.';
  return TABLE_BY_KEY.grades.rows[g - 1]?.label.replace(/^\d+ /, '') ?? '';
}

export function Assessment({ company, result }: Props) {
  const v = result.values;
  const inp = result.inputs;
  const show = (k: string) => fmtCalc(CALC_BY_KEY[k].fmt, v[k]);
  const p = result.params;
  const grade = v.grade;
  const tenor = inp.f_tenor ?? 0;

  return (
    <div className="assessment">
      {/* ------------------------------ rating ------------------------------ */}
      <section className="panel">
        <h3>1. Rating</h3>
        <p className="sub">
          Quantitative score from the {result.year ?? 'latest'} financials, qualitative score from your judgement, then combined and mapped to a grade. Grade 1 is strongest. Grade 10 is default.
        </p>

        <div className="table-wrap short">
          <table className="fin credit-table">
            <thead>
              <tr>
                <th className="label-col">Quantitative factor</th>
                <th className="num">Value</th>
                <th className="num">Score (1 to 5)</th>
                <th className="num">Weight</th>
                <th className="num">Points</th>
              </tr>
            </thead>
            <tbody>
              {SCORE_FACTORS.map((f, i) => {
                const n = i + 1;
                const w = p[`scorecard.${n}.w`] / (v.sc_wsum || 1);
                return (
                  <tr key={n}>
                    <td className="label">{TABLE_BY_KEY.scorecard.rows[i].label}</td>
                    <td className="num">{show(`sc${n}_v`)}</td>
                    <td className="num">{show(`sc${n}_s`)}</td>
                    <td className="num">{(w * 100).toFixed(0)}%</td>
                    <td className="num">{show(`sc${n}_p`)}</td>
                  </tr>
                );
              })}
              <tr className="total">
                <td className="label">Quantitative score</td>
                <td />
                <td />
                <td className="num">100%</td>
                <td className="num">{show('quant')}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="table-wrap short gap-top">
          <table className="fin credit-table">
            <thead>
              <tr>
                <th className="label-col">Qualitative factor</th>
                <th className="num">Score used</th>
                <th className="num">Weight</th>
                <th className="num">Points</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: N_QUAL }, (_, i) => i + 1).map((n) => (
                <tr key={n}>
                  <td className="label">
                    {TABLE_BY_KEY.qual.rows[n - 1].label}
                    {inp[`q${n}`] === null && <span className="tag"> not scored</span>}
                  </td>
                  <td className="num">{show(`q${n}_e`)}</td>
                  <td className="num">{((p[`qual.${n}.w`] / (v.ql_wsum || 1)) * 100).toFixed(0)}%</td>
                  <td className="num">{show(`q${n}_p`)}</td>
                </tr>
              ))}
              <tr className="total">
                <td className="label">Qualitative score</td>
                <td />
                <td className="num">100%</td>
                <td className="num">{show('qual')}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <dl className="facts gap-top">
          <div>
            <dt>Combined score</dt>
            <dd>
              {show('combined')} <span className="muted small-text">({(p.w_quant * 100).toFixed(0)}% quantitative, {((1 - p.w_quant) * 100).toFixed(0)}% qualitative)</span>
            </dd>
          </div>
          <div>
            <dt>Grade from score</dt>
            <dd>{show('grade_model')}</dd>
          </div>
          <div>
            <dt>Analyst override</dt>
            <dd>{inp.override === 0 ? 'None' : `${(inp.override ?? 0) > 0 ? '+' : ''}${inp.override} notch${Math.abs(inp.override ?? 0) === 1 ? '' : 'es'}`}</dd>
          </div>
          <div>
            <dt>Final grade</dt>
            <dd>
              <strong>{grade === null ? 'n.m.' : grade}</strong> {grade !== null && <span className="muted">{gradeWord(grade)}</span>}
            </dd>
          </div>
          <div>
            <dt>12-month PD</dt>
            <dd>{show('pd12')}</dd>
          </div>
        </dl>

        <ol className="ladder" aria-label="Grade scale">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((g) => (
            <li key={g} className={grade === g ? 'on' : ''} aria-current={grade === g ? 'true' : undefined}>
              <span>{g}</span>
              <small>{fmtCalc('pct2', p[`grades.${g}.pd`])}</small>
            </li>
          ))}
        </ol>
        <p className="muted small-text">Boxes show the grade and its illustrative 12-month PD. PDs are placeholders until you calibrate them to your own history.</p>
      </section>

      {/* --------------------------- loss and IFRS 9 --------------------------- */}
      <section className="panel">
        <h3>2. Exposure, loss and IFRS 9</h3>
        <dl className="facts">
          <div>
            <dt>Funded amount</dt>
            <dd>{fmtCalc('money', inp.f_funded)}</dd>
          </div>
          <div>
            <dt>Undrawn commitment</dt>
            <dd>
              {show('undrawn')} <span className="muted small-text">x {show('ccf')}</span>
            </dd>
          </div>
          <div>
            <dt>Exposure at default (EAD)</dt>
            <dd>
              <strong>{show('ead')}</strong>
            </dd>
          </div>
          <div>
            <dt>Collateral recoverable</dt>
            <dd>
              {show('col_net')} <span className="muted small-text">of {show('col_value')} market value, covers {show('cover')} of EAD</span>
            </dd>
          </div>
          <div>
            <dt>Loss given default (LGD)</dt>
            <dd>
              <strong>{show('lgd')}</strong>
            </dd>
          </div>
          <div>
            <dt>12-month expected loss</dt>
            <dd>{show('el12')}</dd>
          </div>
        </dl>

        {Array.from({ length: N_COLLATERAL }, (_, i) => i + 1).some((n) => (inp[`col${n}_type`] ?? 0) >= 1) && (
          <div className="table-wrap short gap-top">
            <table className="fin credit-table">
              <thead>
                <tr>
                  <th className="label-col">Collateral</th>
                  <th className="num">Market value</th>
                  <th className="num">Haircut</th>
                  <th className="num">Recoverable value</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: N_COLLATERAL }, (_, i) => i + 1)
                  .filter((n) => (inp[`col${n}_type`] ?? 0) >= 1)
                  .map((n) => {
                    const t = inp[`col${n}_type`] as number;
                    return (
                      <tr key={n}>
                        <td className="label">{TABLE_BY_KEY.collateral.rows[t - 1].label}</td>
                        <td className="num">{fmtCalc('money', inp[`col${n}_value`])}</td>
                        <td className="num">{fmtCalc('pct', p[`collateral.${t}.hc`])}</td>
                        <td className="num">{show(`col${n}_net`)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}

        <h4>Expected credit loss schedule</h4>
        <div className="table-wrap short">
          <table className="fin credit-table">
            <thead>
              <tr>
                <th className="label-col">Year</th>
                <th className="num">Marginal PD</th>
                <th className="num">Exposure</th>
                <th className="num">Discount factor</th>
                <th className="num">ECL</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: N_YEARS }, (_, i) => i + 1)
                .filter((t) => t <= Math.max(1, tenor))
                .map((t) => (
                  <tr key={t}>
                    <td className="label">Year {t}</td>
                    <td className="num">{show(`e${t}_pd`)}</td>
                    <td className="num">{show(`e${t}_ead`)}</td>
                    <td className="num">{show(`e${t}_df`)}</td>
                    <td className="num">{show(`e${t}_ecl`)}</td>
                  </tr>
                ))}
              <tr className="total">
                <td className="label">12-month ECL</td>
                <td colSpan={3} />
                <td className="num">{show('ecl12')}</td>
              </tr>
              <tr className="total">
                <td className="label">Lifetime ECL</td>
                <td colSpan={3} />
                <td className="num">{show('ecl_life')}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h4>IFRS 9 stage</h4>
        <ul className="tests">
          <li>
            More than {p.sicr_dpd} days past due: <strong>{show('sicr_dpd_f')}</strong>
          </li>
          <li>
            Downgraded {p.sicr_notches} or more notches since origination: <strong>{show('sicr_notch_f')}</strong>
            {inp.o_grade === null && <span className="muted small-text"> (no origination grade entered)</span>}
          </li>
          <li>
            Grade {p.sicr_grade} or worse: <strong>{show('sicr_abs_f')}</strong>
          </li>
          <li>
            In default (90 or more days past due, or flagged): <strong>{show('is_default')}</strong>
          </li>
        </ul>
        <p className="result-line">
          {v.stage === null ? 'n.m.' : STAGE_TEXT[v.stage]} <strong>IFRS 9 ECL: {show('ecl')}</strong>
          {v.ecl_rate !== null && <span className="muted"> ({show('ecl_rate')} of EAD)</span>}
        </p>
      </section>

      {/* --------------------------------- pricing --------------------------------- */}
      <section className="panel">
        <h3>3. Pricing</h3>
        <dl className="facts">
          <div>
            <dt>Proposed rate</dt>
            <dd>{fmtCalc('pct2', inp.f_rate)}</dd>
          </div>
          <div>
            <dt>Minimum rate to meet the target</dt>
            <dd>
              <strong>{show('min_rate')}</strong>
            </dd>
          </div>
          <div>
            <dt>Proposed less minimum</dt>
            <dd>{show('rate_gap')}</dd>
          </div>
          <div>
            <dt>RAROC</dt>
            <dd>
              <strong>{show('raroc')}</strong> <span className="muted small-text">target {fmtCalc('pct', p.roe_target)}</span>
            </dd>
          </div>
          <div>
            <dt>Risk weight and capital held</dt>
            <dd>
              {show('rw_eff')}, {show('k')} of exposure
            </dd>
          </div>
        </dl>
        <p className="muted small-text">
          Minimum rate = cost of funds {fmtCalc('pct', p.cof)} + expected loss {show('el_rate')} + operating cost {fmtCalc('pct2', p.opex)} + capital held x (target return less cost of funds). RAROC is the return on the capital the bank must hold against this exposure.
          {v.sector_hit === 1 && ' The sector risk weight trigger is hit, so the higher CBN risk weight is used.'}
        </p>
      </section>

      {/* ------------------------- pro-forma and covenants ------------------------- */}
      <section className="panel">
        <h3>4. Pro-forma tests and covenants</h3>
        <p className="sub">
          The new facility is added to the {result.year ?? 'latest'} figures. Contingent items count in full and refinanced debt is netted off. Cash proceeds are assumed spent, which is conservative.
        </p>
        <div className="table-wrap short">
          <table className="fin credit-table">
            <thead>
              <tr>
                <th className="label-col">Measure</th>
                <th className="num">Before</th>
                <th className="num">After</th>
                <th className="num">Policy</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="label">Net debt to EBITDA</td>
                <td className="num">{show('cur_lev')}</td>
                <td className="num">{show('pf_lev')}</td>
                <td className="num">at most {fmtCalc('x', p.pol_max_lev)}</td>
                <td>
                  <PassMark v={v.ck_lev} />
                </td>
              </tr>
              <tr>
                <td className="label">Interest cover (EBIT)</td>
                <td className="num">{show('cur_icr')}</td>
                <td className="num">{show('pf_int_cover')}</td>
                <td className="num">at least {fmtCalc('x', p.pol_min_icr)}</td>
                <td>
                  <PassMark v={v.ck_icr} />
                </td>
              </tr>
              <tr>
                <td className="label">DSCR (EBITDA basis)</td>
                <td className="num">{show('cur_dscr')}</td>
                <td className="num">{show('pf_dscr')}</td>
                <td className="num">at least {fmtCalc('x', p.pol_min_dscr)}</td>
                <td>
                  <PassMark v={v.ck_dscr} />
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <h4>Suggested covenants</h4>
        <div className="table-wrap short">
          <table className="fin credit-table">
            <thead>
              <tr>
                <th className="label-col">Covenant</th>
                <th className="num">Suggested level</th>
                <th className="num">Pro-forma</th>
                <th>Headroom</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['Net debt to EBITDA, at most', 'cov_lev', 'pf_lev', 'cov_lev_room', 'EBITDA'],
                  ['Interest cover, at least', 'cov_icr', 'pf_int_cover', 'cov_icr_room', 'EBIT'],
                  ['DSCR, at least', 'cov_dscr', 'pf_dscr', 'cov_dscr_room', 'EBITDA'],
                ] as const
              ).map(([label, lvl, pf, room, what]) => (
                <tr key={lvl}>
                  <td className="label">{label}</td>
                  <td className="num">{show(lvl)}</td>
                  <td className="num">{show(pf)}</td>
                  <td>
                    {v[room] === null ? (
                      'n.m.'
                    ) : (v[room] as number) < 0 ? (
                      <span className="mark fail">✕ Breached on day one</span>
                    ) : (
                      `${what} can fall ${fmtCalc('pct', v[room])} before breach`
                    )}
                  </td>
                </tr>
              ))}
              <tr>
                <td className="label">Tangible net worth, at least</td>
                <td className="num">{show('cov_tnw')}</td>
                <td className="num">{show('cur_tnw')}</td>
                <td className="muted small-text">{fmtCalc('pct', p.cov_headroom)} below the latest figure</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted small-text">
          Covenant levels are the pro-forma figure with {fmtCalc('pct', p.cov_headroom)} headroom, never tighter than the floors on the Parameters tab. A level that is already breached means the structure needs to change (smaller amount, longer tenor, more equity) or the covenant is set for show.
        </p>
      </section>

      {/* ------------------------------- CBN checks ------------------------------- */}
      <section className="panel">
        <h3>5. CBN checks</h3>
        <p className="sub">Rules from the CBN Prudential Guidelines for Deposit Money Banks (August 2019, effective 1 January 2020). Confirm against the original before regulatory reporting.</p>
        <div className="table-wrap short">
          <table className="fin credit-table wrap">
            <thead>
              <tr>
                <th className="label-col">Check</th>
                <th>Result</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="label">Single obligor limit ({fmtCalc('pct', p.cbn_sol)} of shareholders funds)</td>
                <td>
                  <PassMark v={v.sol_pass} />
                </td>
                <td className="wrap-cell">
                  {v.sol_limit === null
                    ? 'Enter shareholders funds on the Proposal tab to test this.'
                    : `Total ${show('obligor')} against a limit of ${show('sol_limit')} (${show('sol_use')} used). ${(v.sol_room as number) >= 0 ? 'Room left' : 'Over by'} ${fmtCalc('money', Math.abs(v.sol_room as number))}. Off-balance sheet items count at ${fmtCalc('pct', p.cbn_obs)}.`}
                </td>
              </tr>
              <tr>
                <td className="label">Large exposure ({fmtCalc('pct', p.cbn_large)} or more of shareholders funds)</td>
                <td>{v.large_exp === null ? <span className="mark none">– Not tested</span> : v.large_exp === 1 ? <span className="mark warn">● Large exposure</span> : <span className="mark pass">✓ Below threshold</span>}</td>
                <td className="wrap-cell">Large exposures are reported to the CBN and their total is capped at 8 times shareholders funds (s. 3.02(d) and (e)).</td>
              </tr>
              <tr>
                <td className="label">Sector concentration ({fmtCalc('pct', p.cbn_sector)} of the loan book)</td>
                <td>{v.sector_hit === 1 ? <span className="mark fail">✕ Trigger hit</span> : <span className="mark pass">✓ Below trigger</span>}</td>
                <td className="wrap-cell">
                  Sector share after this facility is {show('sector_share')}. Above the trigger the risk weight on the whole sector portfolio is {fmtCalc('pct', p.cbn_sector_rw)} (s. 3.03(g)). This is a risk weight rule, not a hard cap.
                </td>
              </tr>
              <tr>
                <td className="label">Tax identification number</td>
                <td>
                  <PassMark v={v.tin_pass} />
                </td>
                <td className="wrap-cell">A corporate borrower must have a TIN (s. 3.23).</td>
              </tr>
              <tr>
                <td className="label">Classification</td>
                <td>
                  <span className="mark none">{v.cbn_class === null ? 'n.m.' : TABLE_BY_KEY.cbn_prov.rows[(v.cbn_class as number) - 1].label}</span>
                </td>
                <td className="wrap-cell">By days past due ({inp.dpd} days). Provision rate {show('cbn_rate')} (s. 6.01 and 6.02).</td>
              </tr>
              <tr>
                <td className="label">Prudential provision</td>
                <td className="num">{show('cbn_prov')}</td>
                <td className="wrap-cell">
                  Funded {show('cbn_prov_funded')}, off-balance sheet {show('cbn_prov_obs')}. IFRS 9 ECL is {show('ecl')}.
                </td>
              </tr>
              <tr>
                <td className="label">Regulatory risk reserve transfer</td>
                <td className="num">{show('rrr')}</td>
                <td className="wrap-cell">When the prudential provision is higher than the IFRS 9 charge, the difference moves from general reserve to a non-distributable regulatory risk reserve (s. 6.06). It is not qualifying capital.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted small-text">
          Basis: {SCALAR_BY_KEY.cbn_sol.source.split(', s.')[0]}. No waiver of the single obligor limit is assumed.
        </p>
      </section>

      {/* ---------------------------- every calculation ---------------------------- */}
      <section className="panel">
        <h3>6. Every calculation</h3>
        <p className="sub">Each figure on this page, with the plain-words formula behind it. The Excel download uses the same definitions as live formulas.</p>
        {CALC_GROUPS.map((g) => (
          <details key={g} className="calc-group">
            <summary>{g}</summary>
            <div className="table-wrap short">
              <table className="fin credit-table wrap">
                <thead>
                  <tr>
                    <th className="label-col">Figure</th>
                    <th className="num">Value</th>
                    <th>How it is worked out</th>
                  </tr>
                </thead>
                <tbody>
                  {CALCS.filter((c) => c.group === g).map((c) => (
                    <Fragment key={c.key}>
                      <tr>
                        <td className="label">{c.label}</td>
                        <td className="num">{fmtCalc(c.fmt, v[c.key])}</td>
                        <td className="wrap-cell">
                          {c.desc}
                          <div className="formula">{formulaText(c)}</div>
                        </td>
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ))}
      </section>
    </div>
  );
}
