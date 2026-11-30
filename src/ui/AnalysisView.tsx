import { Fragment, useMemo } from 'react';
import { GROUPS, METRICS, METRIC_BY_KEY, fmtMetric, yearLabel, type Analysis, type Company, type Severity } from '../engine';
import { Charts } from './Charts';

const RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1 };
export const SEV_GLYPH: Record<Severity, string> = { high: '▲', medium: '●', low: '○' };
export const SEV_WORD: Record<Severity, string> = { high: 'High', medium: 'Medium', low: 'Low' };

const KPIS = ['revenue_growth', 'ebitda_margin', 'net_debt_to_ebitda', 'interest_cover', 'dscr', 'altman_z'];

export function AnalysisView({ company, analysis }: { company: Company; analysis: Analysis }) {
  // metric|year -> worst severity flagged
  const flagMap = useMemo(() => {
    const map = new Map<string, Severity>();
    for (const h of analysis.flags) {
      const k = `${h.metric}|${h.year}`;
      const cur = map.get(k);
      if (!cur || RANK[h.severity] > RANK[cur]) map.set(k, h.severity);
    }
    return map;
  }, [analysis.flags]);

  let latest = -1;
  analysis.hasData.forEach((has, i) => {
    if (has) latest = i;
  });

  if (latest < 0) {
    return (
      <section className="panel">
        <h2>Analysis</h2>
        <p className="empty">Enter some financials on the Financials tab and the analysis appears here.</p>
      </section>
    );
  }
  const latestYear = analysis.years[latest];
  const prev = latest > 0 && analysis.hasData[latest - 1] ? latest - 1 : -1;

  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Latest year: {yearLabel(latestYear, analysis.months[latest])}</h2>
            <p className="sub">Key credit indicators. A marker means a red-flag rule fired; see the Flags tab for the reason.</p>
          </div>
        </div>
        <div className="kpis">
          {KPIS.map((k) => {
            const def = METRIC_BY_KEY[k];
            const sev = flagMap.get(`${k}|${latestYear}`);
            return (
              <div key={k} className={'kpi' + (sev ? ` sev-${sev}` : '')} title={def.desc}>
                <div className="kpi-label">{def.label}</div>
                <div className="kpi-value">{fmtMetric(def.fmt, analysis.metrics[k][latest])}</div>
                <div className="kpi-sub">
                  {sev ? (
                    <span className={`sev-text sev-${sev}`}>
                      {SEV_GLYPH[sev]} {SEV_WORD[sev]} flag
                    </span>
                  ) : (
                    <span className="muted">No flag</span>
                  )}
                  {prev >= 0 && (
                    <span className="muted">
                      {' '}
                      {yearLabel(analysis.years[prev], analysis.months[prev])}: {fmtMetric(def.fmt, analysis.metrics[k][prev])}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <Charts company={company} analysis={analysis} />

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>All metrics</h2>
            <p className="sub">
              {company.currency} {company.unit}. n.m. means not meaningful (for example a zero or negative denominator, or no prior year). Hover a metric name for its meaning.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="fin analysis">
            <thead>
              <tr>
                <th className="sticky-col">Metric</th>
                {analysis.years.map((y, i) => (
                  <th key={y} className="num">
                    {yearLabel(y, analysis.months[i])}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {GROUPS.map((g) => (
                <Fragment key={g}>
                  <tr className="band">
                    <td colSpan={analysis.years.length + 1}>{g}</td>
                  </tr>
                  {METRICS.filter((m) => m.group === g).map((m) => (
                    <tr key={m.key}>
                      <td className="sticky-col label" title={m.desc}>
                        {m.label}
                      </td>
                      {analysis.years.map((y, i) => {
                        const sev = flagMap.get(`${m.key}|${y}`);
                        const v = analysis.metrics[m.key][i];
                        return (
                          <td key={y} className={'num' + (sev ? ` flagged sev-${sev}` : '') + (v === null ? ' nm' : '')} title={sev ? `${SEV_WORD[sev]} flag` : undefined}>
                            {analysis.hasData[i] ? fmtMetric(m.fmt, v) : ''}
                            {sev && <span className="glyph"> {SEV_GLYPH[sev]}</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
