import { useMemo, useState } from 'react';
import { applySnapshot, fetchLive } from '../macro/client';
import { INDICATORS, MACRO_GROUPS, allEffective, isIsoDate, setManual, todayIso, type Effective, type IndicatorDef, type MacroState } from '../macro/indicators';
import { NumberBox } from './credit/widgets';

interface Props {
  macro: MacroState;
  onChange: (next: MacroState) => void;
}

function show(def: IndicatorDef, v: number | null): string {
  if (v === null) return 'No value';
  if (def.fmt === 'pct2') return `${+(v * 100).toFixed(2)}%`;
  return `${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}${def.unit ? ` ${def.unit}` : ''}`;
}

function ModeBadge({ e }: { e: Effective }) {
  if (e.mode === 'none') return <span className="tag">not set</span>;
  return (
    <span className="tag">
      {e.mode === 'manual' ? 'manual' : 'live'}
      {!e.complete && <span className="tag warn"> needs source and date</span>}
      {e.stale && <span className="tag warn"> stale</span>}
    </span>
  );
}

export function MacroView({ macro, onChange }: Props) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const today = todayIso();
  const eff = useMemo(() => Object.fromEntries(allEffective(macro, today).map((e) => [e.key, e])), [macro, today]);
  const inUse = Object.values(eff).filter((e) => e.mode !== 'none').length;
  const stale = Object.values(eff).filter((e) => e.mode !== 'none' && e.stale).length;
  const incomplete = Object.values(eff).filter((e) => e.mode !== 'none' && !e.complete).length;

  async function fetchNow() {
    setBusy(true);
    setNote(null);
    try {
      const snap = await fetchLive();
      onChange(applySnapshot(macro, snap));
      const got = Object.keys(snap.items).length;
      const errs = Object.entries(snap.errors);
      setNote({
        kind: errs.length && got === 0 ? 'error' : 'ok',
        text: `Fetched ${got} value${got === 1 ? '' : 's'}.` + (errs.length ? ` Could not fetch: ${errs.map(([k, m]) => `${INDICATORS.find((d) => d.key === k)?.label ?? k} (${m})`).join('; ')}.` : ' Values you entered by hand are never replaced.'),
      });
    } catch (e) {
      setNote({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="params">
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Macro indicators</h2>
            <p className="sub">
              The domestic and global numbers behind the cost of funds link and the scenarios. Nothing is pre-filled: enter a value with its source and date, or fetch the ones that have a free source. A value you enter always beats a fetched one.
              CBN, NBS, DMO and FMDQ publish no free data feed, so those are entered by hand.
            </p>
          </div>
          <div className="btn-row">
            <button type="button" className="btn primary" onClick={fetchNow} disabled={busy}>
              {busy ? 'Fetching…' : 'Fetch live data'}
            </button>
          </div>
        </div>
        <p className="small-text muted">
          {inUse} of {INDICATORS.length} in use
          {stale > 0 && <span className="tag warn"> · {stale} stale</span>}
          {incomplete > 0 && <span className="tag warn"> · {incomplete} without source or date</span>}
          . Live data needs the Netlify deployment and a free FRED key in the FRED_API_KEY setting (see the README).
        </p>
        {note && (
          <p className={`banner ${note.kind === 'error' ? 'error' : 'info'}`} role="status">
            {note.text}
          </p>
        )}
      </section>

      {MACRO_GROUPS.map((g) => (
        <section className="panel" key={g}>
          <h3>{g === 'Domestic' ? 'Domestic (Nigeria)' : 'Global'}</h3>
          <div className="table-wrap short">
            <table className="fin credit-table macro-table">
              <thead>
                <tr>
                  <th className="label-col">Indicator</th>
                  <th className="num">In use</th>
                  <th className="num">Your value</th>
                  <th>As of</th>
                  <th>Source</th>
                  <th className="num">Fetched</th>
                </tr>
              </thead>
              <tbody>
                {INDICATORS.filter((d) => d.group === g).map((d) => {
                  const e = eff[d.key];
                  const m = macro[d.key]?.manual;
                  const l = macro[d.key]?.live;
                  const pct = d.fmt === 'pct2';
                  return (
                    <tr key={d.key}>
                      <td className="label">
                        <div>{d.label}</div>
                        <div className="muted small-text" title={d.where}>
                          {d.where}
                        </div>
                      </td>
                      <td className="num">
                        <div>
                          <strong>{show(d, e.value)}</strong>
                        </div>
                        <ModeBadge e={e} />
                      </td>
                      <td className="num cell-edit">
                        <NumberBox
                          label={`${d.label}, your value`}
                          unit={pct ? 'pct' : 'plain'}
                          suffix={pct ? '%' : d.unit || undefined}
                          value={m?.value ?? null}
                          onCommit={(x) => onChange(setManual(macro, d.key, { value: x }))}
                        />
                        {m && (
                          <button type="button" className="link-btn small-text" onClick={() => onChange(setManual(macro, d.key, { value: null, asOf: '', source: '' }))}>
                            Clear mine
                          </button>
                        )}
                      </td>
                      <td className="cell-edit">
                        <input
                          type="date"
                          aria-label={`${d.label}, as of date`}
                          value={m?.asOf ?? ''}
                          max={today}
                          onChange={(ev) => onChange(setManual(macro, d.key, { asOf: isIsoDate(ev.target.value) ? ev.target.value : '' }))}
                        />
                      </td>
                      <td className="cell-edit">
                        <input
                          className="source-input"
                          aria-label={`${d.label}, source`}
                          value={m?.source ?? ''}
                          maxLength={300}
                          placeholder="Where the number comes from"
                          onChange={(ev) => onChange(setManual(macro, d.key, { source: ev.target.value }))}
                        />
                      </td>
                      <td className="num">
                        {l ? (
                          <>
                            <div>{show(d, l.value)}</div>
                            <div className="muted small-text" title={l.source}>
                              {l.asOf}
                            </div>
                          </>
                        ) : (
                          <span className="muted small-text">{d.live ? 'not fetched' : 'no free feed'}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
