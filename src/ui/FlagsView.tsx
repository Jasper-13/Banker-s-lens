import { useMemo } from 'react';
import { FLAG_RULES, METRIC_BY_KEY, fmtMetric, type Analysis, type FlagHit, type Severity } from '../engine';
import { SEV_GLYPH, SEV_WORD } from './AnalysisView';

const RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1 };

export function FlagsView({ analysis }: { analysis: Analysis }) {
  const groups = useMemo(() => {
    const byRule = new Map<string, FlagHit[]>();
    for (const h of analysis.flags) byRule.set(h.ruleId, [...(byRule.get(h.ruleId) ?? []), h]);
    return [...byRule.values()].sort((a, b) => {
      const s = RANK[b[0].severity] - RANK[a[0].severity];
      if (s !== 0) return s;
      return Math.max(...b.map((h) => h.year)) - Math.max(...a.map((h) => h.year));
    });
  }, [analysis.flags]);

  const latestIdx = analysis.hasData.lastIndexOf(true);
  const latestYear = latestIdx >= 0 ? analysis.years[latestIdx] : null;
  const count = (s: Severity) => analysis.flags.filter((h) => h.severity === s && h.year === latestYear).length;

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Red flags</h2>
          <p className="sub">
            {latestYear === null
              ? 'Enter financials to run the checks.'
              : `${latestYear}: ${count('high')} high, ${count('medium')} medium, ${count('low')} low. Flags are screening signals that tell you where to look, not credit decisions.`}
          </p>
        </div>
      </div>

      {groups.length === 0 ? (
        <p className="empty">{latestYear === null ? 'Nothing to check yet.' : 'No rule fired in any year. Check the thresholds below suit this sector.'}</p>
      ) : (
        <ul className="flag-list">
          {groups.map((hits) => {
            const h0 = hits[0];
            const fmt = METRIC_BY_KEY[h0.metric].fmt;
            return (
              <li key={h0.ruleId} className={`flag sev-${h0.severity}`}>
                <span className={`badge sev-${h0.severity}`}>
                  {SEV_GLYPH[h0.severity]} {SEV_WORD[h0.severity]}
                </span>
                <div className="flag-body">
                  <div className="flag-title">{h0.label}</div>
                  <div className="flag-years">
                    {hits
                      .slice()
                      .sort((a, b) => b.year - a.year)
                      .map((h) => (
                        <span key={h.year} className="chip">
                          {h.year}: {fmtMetric(fmt, h.value)}
                        </span>
                      ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <details className="rules">
        <summary>All {FLAG_RULES.length} rules and thresholds</summary>
        <p className="sub">
          These are generic screening levels. Change them in <code>src/engine/flags.ts</code>, or edit the blue threshold cells on the Flags sheet of the Excel export.
        </p>
        <table className="fin rules-table">
          <thead>
            <tr>
              <th>Check</th>
              <th>Severity</th>
            </tr>
          </thead>
          <tbody>
            {FLAG_RULES.map((r) => (
              <tr key={r.id}>
                <td className="label">{r.label}</td>
                <td>
                  <span className={`sev-text sev-${r.severity}`}>
                    {SEV_GLYPH[r.severity]} {SEV_WORD[r.severity]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
