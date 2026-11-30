import { useState } from 'react';
import {
  CREDIT_GROUPS,
  LEAF_BY_ID,
  overridesInGroups,
  SCALARS,
  TABLES,
  cellId,
  resolveParams,
  type Basis,
  type ParamOverrides,
  type ScalarDef,
  type TableDef,
} from '../../credit/params';
import type { ParamFmt } from '../../credit/format';
import { BasisBadge, NumberBox, type NumUnit } from './widgets';

interface Props {
  overrides: ParamOverrides;
  onChange: (next: ParamOverrides) => void;
  /** Which groups to show and reset. Defaults to the credit groups. */
  groups?: readonly string[];
  title?: string;
  intro?: string;
}

const CREDIT_INTRO =
  'These numbers drive every credit calculation. Values marked CBN rule come from a CBN document, with the section and date in the source. Values marked Analyst assumption are illustrative starting points that you should replace with your bank figures. They are shared across all companies and saved in this browser.';

function unitFor(fmt: ParamFmt): { unit: NumUnit; suffix?: string } {
  if (fmt === 'pct' || fmt === 'pct2') return { unit: 'pct', suffix: '%' };
  if (fmt === 'x') return { unit: 'plain', suffix: 'x' };
  if (fmt === 'years') return { unit: 'plain', suffix: 'yr' };
  if (fmt === 'days') return { unit: 'plain', suffix: 'days' };
  return { unit: 'plain' };
}

export function ParamsEditor({ overrides, onChange, groups = CREDIT_GROUPS, title = 'Credit parameters', intro = CREDIT_INTRO }: Props) {
  const params = resolveParams(overrides);
  const [open, setOpen] = useState<string | null>(null);
  const shown = overridesInGroups(overrides, groups);
  const edited = Object.keys(shown).length;

  function set(id: string, value: number | null) {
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
    onChange(next);
  }

  function reset(id: string) {
    const next = { ...overrides };
    delete next[id];
    onChange(next);
  }

  const scalarRow = (s: ScalarDef) => {
    const { unit, suffix } = unitFor(s.fmt);
    const isEdited = s.key in overrides;
    return (
      <div className="param-row" key={s.key}>
        <div className="param-label">
          <span>{s.label}</span>
          <div className="param-meta">
            <BasisBadge basis={s.basis} />
            <span className="muted small-text">As of {s.asOf}</span>
            <button type="button" className="link-btn" aria-expanded={open === s.key} onClick={() => setOpen(open === s.key ? null : s.key)}>
              {open === s.key ? 'Hide source' : 'Source'}
            </button>
          </div>
          {open === s.key && <p className="source-text small-text">{s.source}</p>}
        </div>
        <div className="param-control">
          <NumberBox label={s.label} unit={unit} suffix={suffix} value={params[s.key]} onCommit={(x) => set(s.key, x)} />
          {isEdited ? (
            <button type="button" className="link-btn edited" onClick={() => reset(s.key)} title={`Default is ${s.value}`}>
              ● edited, reset
            </button>
          ) : (
            <span className="muted small-text">default</span>
          )}
        </div>
      </div>
    );
  };

  const tableBlock = (t: TableDef) => (
    <div className="param-table" key={t.key}>
      <h4>{t.title}</h4>
      <div className="param-meta">
        <BasisBadge basis={t.basis} />
        <span className="muted small-text">As of {t.asOf}</span>
        <button type="button" className="link-btn" aria-expanded={open === t.key} onClick={() => setOpen(open === t.key ? null : t.key)}>
          {open === t.key ? 'Hide source' : 'Source'}
        </button>
      </div>
      <p className="small-text muted">{t.note}</p>
      {open === t.key && <p className="source-text small-text">{t.source}</p>}
      <div className="table-wrap short">
        <table className="fin credit-table">
          <thead>
            <tr>
              <th className="label-col">Row</th>
              {t.cols.map((c) => (
                <th key={c.key} className="num">
                  {c.label}
                </th>
              ))}
              {t.rows.some((r) => r.basis) && <th>Basis</th>}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r, i) => (
              <tr key={r.label}>
                <td className="label">{r.label}</td>
                {t.cols.map((c) => {
                  const id = cellId(t.key, i + 1, c.key);
                  const { unit, suffix } = unitFor(c.fmt);
                  const isEdited = id in overrides;
                  return (
                    <td key={c.key} className={'num cell-edit' + (isEdited ? ' edited' : '')}>
                      <NumberBox label={`${r.label}, ${c.label}`} unit={unit} suffix={suffix} value={params[id]} onCommit={(x) => set(id, x)} />
                    </td>
                  );
                })}
                {t.rows.some((x) => x.basis) && (
                  <td>
                    <BasisBadge basis={(r.basis ?? t.basis) as Basis} />
                    {r.source && (
                      <button type="button" className="link-btn" onClick={() => setOpen(open === `${t.key}.${i}` ? null : `${t.key}.${i}`)}>
                        Source
                      </button>
                    )}
                    {open === `${t.key}.${i}` && r.source && <p className="source-text small-text">{r.source}</p>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="params">
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>{title}</h2>
            <p className="sub">{intro}</p>
          </div>
          <div className="btn-row">
            <span className="muted small-text">{edited === 0 ? 'Nothing edited' : `${edited} edited`}</span>
            <button
              type="button"
              className="btn small"
              disabled={edited === 0}
              onClick={() => {
                if (window.confirm(`Reset every parameter on this page to its default? (${edited} edited)`)) {
                  const next = { ...overrides };
                  for (const id of Object.keys(shown)) delete next[id];
                  onChange(next);
                }
              }}
            >
              Reset all
            </button>
          </div>
        </div>
      </section>

      {groups.map((g) => (
        <section className="panel" key={g}>
          <h3>{g}</h3>
          {SCALARS.filter((s) => s.group === g).map(scalarRow)}
          {TABLES.filter((t) => t.group === g).map(tableBlock)}
        </section>
      ))}
    </div>
  );
}
