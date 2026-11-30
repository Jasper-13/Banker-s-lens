import { Fragment, useMemo, useState } from 'react';
import { samplePeers } from '../engine/sample';
import type { Company } from '../engine/types';
import { fmtCalc } from '../credit/format';
import { overridesInGroups, SCREEN_GROUPS, type ParamOverrides } from '../credit/params';
import { runScreen, type ScreenRow, type ScreenStatus } from '../valuation/screen';
import { ParamsEditor } from './credit/ParamsEditor';

interface Props {
  companies: Company[];
  overrides: ParamOverrides;
  onOpen: (id: string) => void;
  onOverrides: (next: ParamOverrides) => void;
  onLoadExamples: () => void;
  onExcel: () => void;
  onCsv: (rows: ScreenRow[]) => void;
}

type Sub = 'ranking' | 'params';

const SECTION: Record<ScreenStatus, { title: string; note: string }> = {
  ranked: { title: 'Ranked', note: 'Highest screen score first.' },
  gated: { title: 'Fail a gate', note: 'Listed below the ranked companies because a gate fails. Change this in the Screen parameters.' },
  not_ranked: { title: 'Not ranked', note: 'No data, or too few years of data.' },
};

export function ScreenerView({ companies, overrides, onOpen, onOverrides, onLoadExamples, onExcel, onCsv }: Props) {
  const [sub, setSub] = useState<Sub>('ranking');
  const [open, setOpen] = useState<string | null>(null);
  const rows = useMemo(() => runScreen(companies, overrides), [companies, overrides]);
  const hasExamples = samplePeers().every((p) => companies.some((c) => c.id === p.id));
  const edited = Object.keys(overridesInGroups(overrides, SCREEN_GROUPS)).length;

  const sections = (['ranked', 'gated', 'not_ranked'] as ScreenStatus[]).map((s) => ({ s, items: rows.filter((r) => r.status === s) })).filter((g) => g.items.length > 0);

  return (
    <>
      <section className="panel summary" aria-label="Cash flow screen">
        <div className="panel-head">
          <div>
            <h2>Cash flow screen</h2>
            <p className="sub">
              Ranks the companies you have entered on cash generation, returns, balance sheet strength, value against the market and governance. Every score is worked out from your own numbers with the weights and bands on the Parameters tab, and the reasons are shown.
            </p>
          </div>
          <div className="btn-row">
            <button type="button" className="btn primary" disabled={rows.length === 0} onClick={onExcel}>
              Download screen as Excel
            </button>
            <button type="button" className="btn" disabled={rows.length === 0} onClick={() => onCsv(rows)}>
              Download screen as CSV
            </button>
            {!hasExamples && (
              <button type="button" className="btn" onClick={onLoadExamples} title="Adds two fictional companies so there is something to rank against the sample.">
                Load fictional examples
              </button>
            )}
          </div>
        </div>
        <p className="banner info">
          A ranking aid, not advice. It shows which companies look strongest on the numbers you entered. It does not predict share prices or returns, and a high score is a reason to look closer, not to buy. Companies that have no share price, no DCF or unscored governance are marked provisional.
        </p>
      </section>

      <nav className="tabs sub-tabs" role="tablist" aria-label="Screener sections">
        {(
          [
            ['ranking', 'Ranking'],
            ['params', 'Parameters'],
          ] as [Sub, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={sub === id} className={'tab' + (sub === id ? ' active' : '')} onClick={() => setSub(id)}>
            {label}
            {id === 'params' && edited > 0 && <span className="count info">{edited}</span>}
          </button>
        ))}
      </nav>

      {sub === 'ranking' && (
        <section className="panel">
          {rows.length === 0 ? (
            <p className="muted">No companies yet. Create or import companies from the sidebar, or load the fictional examples. Several Excel files can be imported at once.</p>
          ) : (
            <div className="table-wrap">
              <table className="fin credit-table screen-table">
                <thead>
                  <tr>
                    <th className="num">Rank</th>
                    <th className="label-col">Company</th>
                    <th className="num">Score</th>
                    <th className="num">Gates</th>
                    <th className="num">Cash flow yield</th>
                    <th className="num">FCF margin</th>
                    <th className="num">ROIC</th>
                    <th className="num">Net debt / EBITDA</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {sections.map(({ s, items }) => (
                    <Fragment key={s}>
                      <tr className="screen-section">
                        <td colSpan={9}>
                          <strong>{SECTION[s].title}</strong> <span className="muted small-text">{SECTION[s].note}</span>
                        </td>
                      </tr>
                      {items.map((r) => {
                        const isOpen = open === r.id;
                        const f = (n: number) => r.factors[n - 1].shown;
                        return (
                          <Fragment key={r.id}>
                            <tr className={'screen-row' + (isOpen ? ' open' : '')}>
                              <td className="num">{r.rank === null ? '' : r.tied ? `${r.rank}=` : r.rank}</td>
                              <td className="label">
                                <button type="button" className="link-btn" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)}>
                                  {r.name}
                                </button>
                                {(r.result.values.prov_n ?? 0) > 0 && r.score !== null && <span className="tag warn"> provisional</span>}
                              </td>
                              <td className="num">
                                {r.score === null ? (
                                  'n.m.'
                                ) : (
                                  <span className="score-cell">
                                    <span className="score-bar" aria-hidden="true">
                                      <span className="score-fill" style={{ width: `${Math.max(0, Math.min(100, r.score))}%` }} />
                                    </span>
                                    <span>{Math.round(r.score)}</span>
                                  </span>
                                )}
                              </td>
                              <td className="num">{r.score === null ? '' : r.gatesFailed === 0 ? <span className="mark pass">✓ All pass</span> : <span className="mark fail">✕ {r.gatesFailed} failed</span>}</td>
                              <td className="num">{f(1)}</td>
                              <td className="num">{f(2)}</td>
                              <td className="num">{f(5)}</td>
                              <td className="num">{f(7)}</td>
                              <td className="num">
                                <button type="button" className="btn small" onClick={() => onOpen(r.id)}>
                                  Open valuation
                                </button>
                              </td>
                            </tr>
                            {isOpen && (
                              <tr className="screen-detail">
                                <td />
                                <td colSpan={8}>
                                  <Detail row={r} />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small-text gap-top">Select a company name to see why it scores as it does. Numbers use the latest year with data and, where marked, the average of the last three years.</p>
        </section>
      )}

      {sub === 'params' && (
        <ParamsEditor
          overrides={overrides}
          onChange={onOverrides}
          groups={SCREEN_GROUPS}
          title="Screen parameters"
          intro="The weights and score bands for each factor, and the gates a company has to pass. They are illustrative starting points, shared across all companies and saved in this browser. Change them to reflect what you look for. Every value can be edited, and an edited value is marked and can be reset."
        />
      )}
    </>
  );
}

function Detail({ row }: { row: ScreenRow }) {
  return (
    <div className="screen-explain">
      <div className="reasons">
        {row.strengths.length > 0 && (
          <div>
            <h4>What helps the score</h4>
            <ul className="plain-list">
              {row.strengths.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        {row.concerns.length > 0 && (
          <div>
            <h4>What holds it back</h4>
            <ul className="plain-list">
              {row.concerns.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        {row.notes.length > 0 && (
          <div>
            <h4>Missing or provisional</h4>
            <ul className="plain-list">
              {row.notes.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <table className="fin credit-table">
        <thead>
          <tr>
            <th className="label-col">Factor</th>
            <th className="num">Value</th>
            <th className="num">Score (1 to 5)</th>
            <th className="num">Weight</th>
            <th className="num">Points</th>
          </tr>
        </thead>
        <tbody>
          {row.factors.map((f) => (
            <tr key={f.n}>
              <td className="label">{f.label}</td>
              <td className="num">{f.shown}</td>
              <td className="num">{f.score === null ? 'n.m.' : f.score.toFixed(2)}</td>
              <td className="num">{(f.weight * 100).toFixed(0)}%</td>
              <td className="num">{fmtCalc('score', f.points)}</td>
            </tr>
          ))}
          <tr className="total">
            <td className="label">Screen score (1 to 5, then rescaled to 0 to 100)</td>
            <td />
            <td className="num">{fmtCalc('score', row.result.values.gem_avg)}</td>
            <td className="num">100%</td>
            <td className="num">{row.score === null ? 'n.m.' : row.score.toFixed(1)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
