import type { Company } from '../../engine/types';
import { INPUT_BY_KEY, INPUT_DEFS, INPUT_GROUPS, resolveInputs, sanitizeInput, type InputDef } from '../../credit/inputs';
import { TABLE_BY_KEY } from '../../credit/params';
import { N_COLLATERAL, N_QUAL } from '../../credit/defs';
import { RUBRICS } from '../../credit/rubrics';
import { NumberBox } from './widgets';

interface Props {
  company: Company;
  onChange: (fn: (c: Company) => Company) => void;
}

function optionsFor(def: InputDef): { value: number; label: string }[] {
  const ch = def.choices;
  if (!ch) return [];
  const labels = 'table' in ch ? TABLE_BY_KEY[ch.table].rows.map((r) => r.label) : ch.list;
  const out = labels.map((label, i) => ({ value: ch.base + i, label }));
  if (def.min === 0 && ch.base === 1) out.unshift({ value: 0, label: 'None' });
  return out;
}

const OVERRIDE_OPTIONS = [-3, -2, -1, 0, 1, 2, 3].map((n) => ({
  value: n,
  label: n === 0 ? 'No override' : n < 0 ? `${-n} notch${n === -1 ? '' : 'es'} better` : `${n} notch${n === 1 ? '' : 'es'} worse`,
}));

export function ProposalForm({ company, onChange }: Props) {
  const inputs = resolveInputs(company.credit);

  function setInput(key: string, v: number | null) {
    onChange((c) => {
      const cur = c.credit ?? { v: {}, reason: '' };
      const next = { ...cur.v };
      const clean = v === null ? undefined : sanitizeInput(INPUT_BY_KEY[key], v);
      if (clean === undefined) delete next[key];
      else next[key] = clean;
      return { ...c, credit: { ...cur, v: next } };
    });
  }

  function control(def: InputDef) {
    const v = inputs[def.key];
    if (def.key === 'override' || def.kind === 'code' || def.kind === 'flag') {
      const opts = def.key === 'override' ? OVERRIDE_OPTIONS : optionsFor(def);
      return (
        <select aria-label={def.label} value={v ?? ''} onChange={(e) => setInput(def.key, Number(e.target.value))}>
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    }
    if (def.kind === 'pct') return <NumberBox label={def.label} value={v} unit="pct" suffix="%" onCommit={(x) => setInput(def.key, x)} />;
    if (def.kind === 'money') return <NumberBox label={def.label} value={v} unit="money" suffix={`${company.currency} ${company.unit}`} onCommit={(x) => setInput(def.key, x)} />;
    return (
      <NumberBox
        label={def.label}
        value={v}
        unit="plain"
        suffix={def.kind === 'days' ? 'days' : undefined}
        placeholder={def.default === null ? 'Not applicable' : undefined}
        onCommit={(x) => setInput(def.key, x)}
      />
    );
  }

  const row = (def: InputDef) => (
    <div className="credit-row" key={def.key}>
      <div className="credit-label">
        <span>{def.label}</span>
        {def.hint && <small className="muted">{def.hint}</small>}
      </div>
      <div className="credit-control">{control(def)}</div>
    </div>
  );

  const generic = (group: string) => INPUT_DEFS.filter((d) => d.group === group).map(row);

  return (
    <div className="proposal">
      <p className="sub">
        Amounts are in {company.currency} {company.unit}, the same as the financial statements. The ratios used in the scorecard come from the latest year with data on the Financials tab.
      </p>

      {INPUT_GROUPS.map((group) => {
        if (group === 'Collateral') {
          return (
            <section className="panel" key={group}>
              <h3>Collateral</h3>
              <p className="sub">Up to four items. Pick the type, then enter its current market or valuation amount. The haircut and time to realise for each type are on the Parameters tab.</p>
              <div className="collateral-grid">
                <div className="cg-head">Type</div>
                <div className="cg-head">Market value</div>
                {Array.from({ length: N_COLLATERAL }, (_, i) => i + 1).map((n) => {
                  const t = INPUT_BY_KEY[`col${n}_type`];
                  const val = INPUT_BY_KEY[`col${n}_value`];
                  return (
                    <div className="cg-row" key={n}>
                      <div>{control(t)}</div>
                      <div>{control(val)}</div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        }
        if (group === 'Qualitative scores') {
          return (
            <section className="panel" key={group}>
              <h3>Qualitative scores</h3>
              <p className="sub">
                Score each factor from 1 (weak) to 5 (strong) from what you know of the borrower. A factor left unscored counts as a neutral 3 and the rating is marked provisional until all eight are scored.
              </p>
              <div className="qual-list">
                {Array.from({ length: N_QUAL }, (_, i) => i + 1).map((n) => {
                  const key = `q${n}`;
                  const cur = inputs[key];
                  const rub = RUBRICS[n - 1];
                  const name = TABLE_BY_KEY.qual.rows[n - 1].label;
                  return (
                    <fieldset className="qual" key={key}>
                      <legend>{name}</legend>
                      <p className="muted small-text">{rub.ask}</p>
                      <div className="seg" role="radiogroup" aria-label={name}>
                        {[1, 2, 3, 4, 5].map((s) => (
                          <button key={s} type="button" role="radio" aria-checked={cur === s} className={'seg-btn' + (cur === s ? ' on' : '')} onClick={() => setInput(key, s)}>
                            {s}
                          </button>
                        ))}
                        <button type="button" role="radio" aria-checked={cur === null} className={'seg-btn wide' + (cur === null ? ' on' : '')} onClick={() => setInput(key, null)}>
                          Not scored
                        </button>
                      </div>
                      <p className="small-text qual-desc">{cur === null ? 'Counts as the neutral default until scored.' : `${cur}: ${rub.levels[cur - 1]}`}</p>
                    </fieldset>
                  );
                })}
              </div>
            </section>
          );
        }
        return (
          <section className="panel" key={group}>
            <h3>{group}</h3>
            {generic(group)}
            {group === 'Status and overrides' && (
              <label className="field reason">
                <span>Reason for any override, and any other note for the file</span>
                <textarea
                  rows={3}
                  value={company.credit?.reason ?? ''}
                  placeholder="For example: sponsor guarantee not captured in the scorecard, one-off FX loss in the latest year."
                  onChange={(e) => onChange((c) => ({ ...c, credit: { v: c.credit?.v ?? {}, reason: e.target.value.slice(0, 2000) } }))}
                />
              </label>
            )}
          </section>
        );
      })}
    </div>
  );
}
