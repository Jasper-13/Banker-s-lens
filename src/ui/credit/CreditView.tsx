import { useMemo, useState } from 'react';
import type { Analysis, Company } from '../../engine/types';
import { CALC_BY_KEY } from '../../credit/defs';
import { fmtCalc } from '../../credit/format';
import { CREDIT_GROUPS, overridesInGroups, type ParamOverrides } from '../../credit/params';
import { runCredit } from '../../credit/run';
import { macroValues, type MacroState } from '../../macro/indicators';
import { Assessment, gradeWord } from './Assessment';
import { ParamsEditor } from './ParamsEditor';
import { ProposalForm } from './ProposalForm';
import { PassMark } from './widgets';

type Sub = 'proposal' | 'assessment' | 'params';

const CHECKS = ['ck_sol', 'ck_tin', 'ck_sector', 'ck_grade', 'ck_lev', 'ck_icr', 'ck_dscr', 'ck_raroc'] as const;

interface Props {
  company: Company;
  analysis: Analysis;
  overrides: ParamOverrides;
  macro: MacroState;
  onCompany: (fn: (c: Company) => Company) => void;
  onOverrides: (next: ParamOverrides) => void;
}

export function CreditView({ company, analysis, overrides, macro, onCompany, onOverrides }: Props) {
  const [sub, setSub] = useState<Sub>('proposal');
  const result = useMemo(() => runCredit(company, analysis, overrides, macroValues(macro)), [company, analysis, overrides, macro]);
  const v = result.values;
  const show = (k: string) => fmtCalc(CALC_BY_KEY[k].fmt, v[k]);
  const hasFacility = (result.inputs.f_amount ?? 0) > 0 || (result.inputs.f_funded ?? 0) > 0;
  const provisional = (v.q_unscored ?? 0) > 0;
  const fails = v.ck_fail ?? 0;

  return (
    <>
      <section className="panel summary" aria-label="Credit summary">
        <div className="panel-head">
          <div>
            <h2>Credit assessment</h2>
            <p className="sub">
              {result.year === null
                ? 'Enter financials on the Financials tab first. The scorecard and pro-forma tests use the latest year with data.'
                : `Financial ratios from ${result.year}. Amounts in ${company.currency} ${company.unit}. Output is decision support, not a credit decision.`}
            </p>
          </div>
        </div>

        {!hasFacility && result.year !== null && <p className="banner info">Describe the proposed facility on the Proposal tab (limit, funded amount, tenor, rate) to see exposure, loss and pricing.</p>}

        <div className="kpis">
          <div className="kpi" title="Final internal grade, 1 strongest to 9 weakest, 10 default.">
            <div className="kpi-label">Internal grade</div>
            <div className="kpi-value">{v.grade === null ? 'n.m.' : v.grade}</div>
            <div className="kpi-sub">
              {v.grade !== null && gradeWord(v.grade)}
              {provisional && <span className="tag warn"> provisional, {v.q_unscored} unscored</span>}
            </div>
          </div>
          <div className="kpi">
            <div className="kpi-label">12-month PD</div>
            <div className="kpi-value">{show('pd12')}</div>
            <div className="kpi-sub muted">Illustrative table</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">IFRS 9 stage</div>
            <div className="kpi-value">{v.stage === null ? 'n.m.' : v.stage}</div>
            <div className="kpi-sub muted">{v.stage === 1 ? '12-month ECL' : 'Lifetime ECL'}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">IFRS 9 ECL</div>
            <div className="kpi-value">{show('ecl')}</div>
            <div className="kpi-sub muted">{v.ecl_rate === null ? '' : `${show('ecl_rate')} of EAD`}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Exposure and LGD</div>
            <div className="kpi-value">{show('ead')}</div>
            <div className="kpi-sub muted">LGD {show('lgd')}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Minimum rate</div>
            <div className="kpi-value">{show('min_rate')}</div>
            <div className="kpi-sub muted">Proposed {fmtCalc('pct2', result.inputs.f_rate)}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Single obligor use</div>
            <div className="kpi-value">{show('sol_use')}</div>
            <div className="kpi-sub muted">CBN limit {fmtCalc('pct', result.params.cbn_sol)} of funds</div>
          </div>
          <div className={'kpi' + (fails > 0 ? ' sev-high' : '')}>
            <div className="kpi-label">Checks failed</div>
            <div className="kpi-value">{fails}</div>
            <div className="kpi-sub muted">of {CHECKS.length}, see below</div>
          </div>
        </div>

        <ul className="check-strip" aria-label="Checks">
          {CHECKS.map((k) => (
            <li key={k}>
              <PassMark v={v[k]} /> <span>{CALC_BY_KEY[k].label}</span>
            </li>
          ))}
        </ul>
      </section>

      <nav className="tabs sub-tabs" role="tablist" aria-label="Credit sections">
        {(
          [
            ['proposal', 'Proposal'],
            ['assessment', 'Assessment'],
            ['params', 'Parameters'],
          ] as [Sub, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={sub === id} className={'tab' + (sub === id ? ' active' : '')} onClick={() => setSub(id)}>
            {label}
            {id === 'params' && Object.keys(overridesInGroups(overrides, CREDIT_GROUPS)).length > 0 && <span className="count info">{Object.keys(overridesInGroups(overrides, CREDIT_GROUPS)).length}</span>}
          </button>
        ))}
      </nav>

      {sub === 'proposal' && <ProposalForm company={company} onChange={onCompany} />}
      {sub === 'assessment' && <Assessment company={company} result={result} />}
      {sub === 'params' && <ParamsEditor overrides={overrides} onChange={onOverrides} />}
    </>
  );
}
