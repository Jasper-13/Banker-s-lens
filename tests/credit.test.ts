import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { FLAG_RULES } from '../src/engine/flags';
import { emptyCompany } from '../src/engine/company';
import { sampleCompany } from '../src/engine/sample';
import type { Company } from '../src/engine/types';
import { FIELD_BY_KEY } from '../src/engine/fields';
import { METRIC_BY_KEY } from '../src/engine/metrics';
import { INDICATOR_BY_KEY } from '../src/macro/indicators';
import { type CExpr, type Env, NM, add, cmp, collect, div, evaluate, max, min, num, pow, tbl, toExcel } from '../src/credit/calc';
import { CALCS, CALC_BY_KEY, N_QUAL, SCORE_FACTORS } from '../src/credit/defs';
import { formulaText } from '../src/credit/describe';
import { INPUT_BY_KEY, INPUT_DEFS, sanitizeCreditData } from '../src/credit/inputs';
import { LEAF_BY_ID, SCALARS, SCALAR_BY_KEY, TABLES, TABLE_BY_KEY, sanitizeOverrides } from '../src/credit/params';
import { latestDataIndex, latestIndex, runCredit, type CreditResult } from '../src/credit/run';

const run = (c: Company, overrides = {}): CreditResult => runCredit(c, analyze(c, FLAG_RULES), overrides);
const withCredit = (v: Record<string, number>, base = sampleCompany()): Company => ({ ...base, credit: { v: { ...base.credit!.v, ...v }, reason: '' } });
const val = (r: CreditResult, k: string) => r.values[k];
const near = (a: number | null, b: number, tol = 1e-9) => {
  expect(a).not.toBeNull();
  expect(Math.abs((a as number) - b)).toBeLessThan(tol);
};

describe('credit definitions are consistent', () => {
  it('has unique calc keys', () => {
    expect(new Set(CALCS.map((c) => c.key)).size).toBe(CALCS.length);
  });

  it('every reference resolves and calcs only use earlier calcs', () => {
    const seen = new Set<string>();
    for (const c of CALCS) {
      const { refs, tables } = collect(c.expr);
      for (const name of refs) {
        const [ns, ...rest] = name.split('.');
        const key = rest.join('.');
        if (ns === 'in') expect(INPUT_BY_KEY[key], `${c.key} uses input ${key}`).toBeDefined();
        else if (ns === 'p') expect(LEAF_BY_ID[key], `${c.key} uses param ${key}`).toBeDefined();
        else if (ns === 'm') expect(METRIC_BY_KEY[key], `${c.key} uses metric ${key}`).toBeDefined();
        else if (ns === 'f') expect(FIELD_BY_KEY[key], `${c.key} uses field ${key}`).toBeDefined();
        else if (ns === 'c') expect(seen.has(key), `${c.key} uses ${key} before it is defined`).toBe(true);
        else if (ns === 'k') expect(INDICATOR_BY_KEY[key], `${c.key} uses macro indicator ${key}`).toBeDefined();
        else expect(name).toBe('x.hasdata');
      }
      for (const tc of tables) {
        const [t, col] = tc.split('.');
        expect(TABLE_BY_KEY[t], `${c.key} uses table ${t}`).toBeDefined();
        expect(TABLE_BY_KEY[t].cols.some((x) => x.key === col), `${c.key} uses ${tc}`).toBe(true);
      }
      seen.add(c.key);
    }
  });

  it('scorecard factors match the parameter table and the metrics', () => {
    expect(TABLE_BY_KEY.scorecard.rows.length).toBe(SCORE_FACTORS.length);
    for (const f of SCORE_FACTORS) expect(METRIC_BY_KEY[f.metric]).toBeDefined();
    expect(TABLE_BY_KEY.qual.rows.length).toBe(N_QUAL);
    for (const r of TABLE_BY_KEY.scorecard.rows) {
      const { t1, t2, t3, t4 } = r.v;
      expect(t1 < t2 && t2 < t3 && t3 < t4, r.label).toBe(true);
    }
  });

  it('grade cut-offs fall as the grade worsens and PDs rise', () => {
    const rows = TABLE_BY_KEY.grades.rows;
    for (let i = 1; i < 8; i++) expect(rows[i].v.cut).toBeLessThan(rows[i - 1].v.cut);
    for (let i = 1; i < rows.length; i++) expect(rows[i].v.pd).toBeGreaterThan(rows[i - 1].v.pd);
    expect(rows[9].v.pd).toBe(1);
  });

  it('collateral and facility choices line up with the input limits', () => {
    expect(TABLE_BY_KEY.collateral.rows.length).toBe(INPUT_BY_KEY.col1_type.max);
    expect(TABLE_BY_KEY.ftypes.rows.length).toBe(INPUT_BY_KEY.f_type.max);
  });

  it('every parameter names its source and date, and no text uses a dash as punctuation', () => {
    for (const s of SCALARS) {
      expect(s.source.length, s.key).toBeGreaterThan(10);
      expect(s.asOf.length, s.key).toBeGreaterThan(3);
    }
    for (const t of TABLES) {
      expect(t.source.length).toBeGreaterThan(10);
      for (const r of t.rows) if (r.basis) expect(r.source, r.label).toBeTruthy();
    }
    const texts: string[] = [
      ...SCALARS.flatMap((s) => [s.label, s.source]),
      ...TABLES.flatMap((t) => [t.title, t.note, t.source, ...t.rows.flatMap((r) => [r.label, r.source ?? ''])]),
      ...CALCS.flatMap((c) => [c.label, c.desc]),
      ...INPUT_DEFS.flatMap((d) => [d.label, d.hint ?? '']),
    ];
    for (const t of texts) {
      expect(t.includes('—'), t).toBe(false);
      expect(t.includes('–'), t).toBe(false);
      expect(t.includes(' - '), t).toBe(false);
    }
  });

  it('every calc has a readable formula', () => {
    for (const c of CALCS) expect(formulaText(c).length, c.key).toBeGreaterThan(0);
  });
});

describe('calc DSL', () => {
  const env: Env = { ref: () => null, tbl: (_t, _c, i) => (i >= 1 && i <= 3 ? i * 10 : null) };
  it('propagates null through arithmetic, comparisons and min/max', () => {
    expect(evaluate(add(num(1), NM), env)).toBeNull();
    expect(evaluate(cmp('>=', NM, num(0)), env)).toBeNull();
    expect(evaluate(max(num(1), NM), env)).toBeNull();
    expect(evaluate(min(num(1), num(2)), env)).toBe(1);
  });
  it('treats division by zero as n.m.', () => {
    expect(evaluate(div(num(1), num(0)), env)).toBeNull();
  });
  it('table lookups outside the range give n.m.', () => {
    expect(evaluate(tbl('x', 'y', num(0)), env)).toBeNull();
    expect(evaluate(tbl('x', 'y', num(4)), env)).toBeNull();
    expect(evaluate(tbl('x', 'y', num(2)), env)).toBe(20);
    expect(evaluate(tbl('x', 'y', num(2.9)), env)).toBe(20);
  });
  it('renders guarded Excel for comparisons and lookups', () => {
    const x = { ref: (n: string) => `[${n}]`, range: () => '$A$1:$A$3', rows: () => 3 };
    const c = toExcel(cmp('>=', { k: 'ref', name: 'a' } as CExpr, num(2)), x);
    expect(c).toBe('IF(AND(ISNUMBER([a]),ISNUMBER(2)),([a]>=2)*1,"")');
    const t = toExcel(tbl('t', 'c', { k: 'ref', name: 'i' } as CExpr), x);
    expect(t).toContain('INDEX($A$1:$A$3,[i])');
    expect(t).toContain('[i]>=1');
    expect(toExcel(pow(num(2), num(-0.5)), x)).toBe('(2^(-0.5))');
  });
});

describe('credit results for the fictional sample (checked by hand)', () => {
  const r = run(sampleCompany());
  it('scores the scorecards', () => {
    // EBITDA 12,800; net debt 30,530; EBIT 9,400; finance costs 7,100; principal repaid 5,100.
    near(val(r, 'sc1_v'), 30530 / 12800);
    expect(val(r, 'sc1_s')).toBe(4); // lower is better, 2.39x is at or under 2.5, 3.5 and 5.0
    expect(val(r, 'sc3_s')).toBe(2); // interest cover 1.32x reaches only t1 (1.0)
    expect(val(r, 'sc4_s')).toBe(2); // DSCR 1.05x reaches only t1 (1.0)
    near(val(r, 'quant'), (60 + 24 + 30 + 30 + 16 + 30 + 21 + 20 + 24) / 100);
    near(val(r, 'qual'), (60 + 45 + 60 + 45 + 20 + 30 + 20 + 15) / 100);
    near(val(r, 'combined'), 0.7 * 2.55 + 0.3 * 2.95);
  });
  it('grades and prices default risk', () => {
    expect(val(r, 'grade')).toBe(6); // 2.67 is below the cut-offs of grades 1 to 5 only
    near(val(r, 'pd12'), 0.05);
  });
  it('computes exposure, collateral and LGD', () => {
    expect(val(r, 'ead')).toBe(8000);
    near(val(r, 'col1_net'), (9000 * 0.5 * 0.95) / Math.pow(1.32, 3));
    near(val(r, 'col2_net'), (6000 * 0.4 * 0.95) / Math.pow(1.32, 2));
    const net = (9000 * 0.5 * 0.95) / Math.pow(1.32, 3) + (6000 * 0.4 * 0.95) / Math.pow(1.32, 2);
    near(val(r, 'lgd'), ((8000 - net) * 0.6) / 8000);
    near(val(r, 'el12'), 0.05 * (((8000 - net) * 0.6) / 8000) * 8000);
  });
  it('builds the ECL schedule', () => {
    near(val(r, 'e2_pd'), 0.95 * 0.05);
    near(val(r, 'e3_pd'), 0.95 * 0.95 * 0.05);
    expect(val(r, 'e2_ead')).toBe(6400);
    expect(val(r, 'e6_ead')).toBe(0);
    near(val(r, 'e1_df'), Math.pow(1.32, -0.5));
    const lgd = val(r, 'lgd') as number;
    near(val(r, 'e1_ecl'), 0.05 * lgd * 8000 * Math.pow(1.32, -0.5));
    expect(val(r, 'stage')).toBe(1);
    near(val(r, 'ecl'), val(r, 'ecl12') as number);
    expect(val(r, 'ecl_life') as number).toBeGreaterThan(val(r, 'ecl12') as number);
  });
  it('applies CBN limits and provisions', () => {
    expect(val(r, 'obligor')).toBe(33000);
    expect(val(r, 'sol_limit')).toBe(80000);
    expect(val(r, 'sol_pass')).toBe(1);
    expect(val(r, 'cbn_class')).toBe(1);
    expect(val(r, 'cbn_prov')).toBe(160); // 2% of 8,000
    near(val(r, 'rrr'), 160 - (val(r, 'ecl') as number));
    near(val(r, 'sector_share'), 68000 / 908000);
  });
  it('prices the facility', () => {
    const el = val(r, 'el_rate') as number;
    near(val(r, 'min_rate'), 0.2 + el + 0.02 + 0.16 * (0.25 - 0.2));
    near(val(r, 'raroc'), (0.32 - 0.2 * 0.84 - 0.02 - el) / 0.16);
  });
  it('runs the pro-forma tests', () => {
    near(val(r, 'pf_lev'), (30530 + 8000) / 12800);
    near(val(r, 'pf_int_cover'), 9400 / (7100 + 8000 * 0.32));
    near(val(r, 'pf_dscr'), 12800 / (7100 + 5100 + 8000 * (0.32 + 0.2)));
    expect(val(r, 'ck_icr')).toBe(0);
    expect(val(r, 'ck_dscr')).toBe(0);
    expect(val(r, 'ck_fail')).toBe(2);
  });
  it('suggests covenants with headroom', () => {
    near(val(r, 'cov_lev'), ((30530 + 8000) / 12800) * 1.25);
    near(val(r, 'cov_lev_room'), 0.2);
    expect(val(r, 'cov_icr')).toBe(1.5); // floor, because 0.97x x 0.75 is lower
    expect(val(r, 'cov_icr_room') as number).toBeLessThan(0); // day one breach
  });
});

describe('credit edge cases', () => {
  it('unsecured exposure takes the unsecured LGD', () => {
    const r = run(withCredit({ col1_type: 0, col2_type: 0 }));
    near(val(r, 'lgd'), 0.6);
    expect(val(r, 'col_net')).toBe(0);
  });

  it('floors the LGD when collateral is plentiful', () => {
    const r = run(withCredit({ col1_type: 1, col1_value: 100000 })); // cash, no haircut
    near(val(r, 'lgd'), 0.1);
  });

  it('treats 90 days past due as default: grade 10, PD 100%, Stage 3, no 0^0 error', () => {
    const r = run(withCredit({ dpd: 120, past_due: 1000 }));
    expect(val(r, 'is_default')).toBe(1);
    expect(val(r, 'grade')).toBe(10);
    expect(val(r, 'pd12')).toBe(1);
    expect(val(r, 'stage')).toBe(3);
    expect(val(r, 'e2_pd')).toBe(0);
    expect(val(r, 'e10_pd')).toBe(0);
    const lgd = val(r, 'lgd') as number;
    near(val(r, 'ecl'), lgd * 8000 * Math.pow(1.32, -0.5));
    near(val(r, 'ecl_life'), val(r, 'ecl12') as number);
    expect(val(r, 'min_rate')).toBeNull();
    expect(val(r, 'ck_grade')).toBe(0);
    // CBN: 120 days is sub-standard. 1,000 past due at 100%, rest at 20%.
    expect(val(r, 'cbn_class')).toBe(3);
    near(val(r, 'cbn_prov'), 1000 + 7000 * 0.2);
  });

  it('classifies by days past due at the CBN boundaries', () => {
    const cls = (d: number) => val(run(withCredit({ dpd: d })), 'cbn_class');
    expect([cls(0), cls(30), cls(31), cls(90), cls(91), cls(180), cls(181), cls(360), cls(361)]).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5]);
  });

  it('flags unlikely to pay as at least sub-standard and in default', () => {
    const r = run(withCredit({ default_flag: 1 }));
    expect(val(r, 'cbn_class')).toBe(3);
    expect(val(r, 'grade')).toBe(10);
  });

  it('moves to Stage 2 on days past due, on downgrade since origination, and on a poor absolute grade', () => {
    expect(val(run(withCredit({ dpd: 30 })), 'stage')).toBe(1);
    expect(val(run(withCredit({ dpd: 31 })), 'stage')).toBe(2);
    expect(val(run(withCredit({ o_grade: 3 })), 'stage')).toBe(2); // grade 6 vs 3 is 3 notches
    expect(val(run(withCredit({ o_grade: 4 })), 'stage')).toBe(1); // 2 notches
    const worse = run(withCredit({ override: 2 }));
    expect(val(worse, 'grade')).toBe(8);
    expect(val(worse, 'stage')).toBe(2);
    expect(val(worse, 'ecl') as number).toBeGreaterThan(val(run(sampleCompany()), 'ecl') as number);
  });

  it('keeps the grade between 1 and 9 under overrides', () => {
    expect(val(run(withCredit({ override: 3 })), 'grade')).toBe(9);
    expect(val(run(withCredit({ override: -3 })), 'grade')).toBe(3);
    const strong = run(withCredit({ override: -3, q1: 5, q2: 5, q3: 5, q4: 5, q5: 5, q6: 5, q7: 5, q8: 5 }));
    expect(val(strong, 'grade') as number).toBeGreaterThanOrEqual(1);
  });

  it('flags a single obligor limit breach and the sector risk weight trigger', () => {
    const r = run(withCredit({ b_existing: 75000, b_sector: 400000 }));
    expect(val(r, 'obligor')).toBe(83000);
    expect(val(r, 'sol_pass')).toBe(0);
    near(val(r, 'sol_room'), -3000);
    expect(val(r, 'ck_sol')).toBe(0);
    expect(val(r, 'sector_hit')).toBe(1);
    expect(val(r, 'rw_eff')).toBe(1.5);
    near(val(r, 'k'), 0.24);
    const base = run(sampleCompany());
    expect(val(r, 'min_rate') as number).toBeGreaterThan(val(base, 'min_rate') as number);
  });

  it('is n.m. for the single obligor limit until shareholders funds are entered', () => {
    const r = run(withCredit({ b_sf: 0 }));
    expect(val(r, 'sol_limit')).toBeNull();
    expect(val(r, 'sol_pass')).toBeNull();
    expect(val(r, 'ck_sol')).toBeNull();
  });

  it('fails the TIN check when there is no TIN', () => {
    const r = run(withCredit({ tin: 0 }));
    expect(val(r, 'tin_pass')).toBe(0);
    expect(val(r, 'ck_tin')).toBe(0);
  });

  it('converts undrawn commitments', () => {
    const r = run(withCredit({ f_type: 2, f_amount: 10000, f_funded: 4000 }));
    expect(val(r, 'undrawn')).toBe(6000);
    expect(val(r, 'ead')).toBe(4000 + 0.75 * 6000);
    expect(val(r, 'new_cbn')).toBe(4000 + 0.5 * 6000);
    near(val(r, 'cbn_prov_obs'), 6000 * 0.5 * 0.02);
  });

  it('handles an unfunded guarantee', () => {
    const r = run(withCredit({ f_type: 4, f_amount: 1000, f_funded: 0 }));
    expect(val(r, 'ead')).toBe(1000);
    expect(val(r, 'new_cbn')).toBe(500);
    expect(val(r, 'cbn_prov_funded')).toBe(0);
  });

  it('pro-forma equals the current position when the facility only refinances existing debt', () => {
    const r = run(withCredit({ f_refinanced: 8000 }));
    expect(val(r, 'new_debt')).toBe(0);
    near(val(r, 'pf_lev'), val(r, 'cur_lev') as number);
    near(val(r, 'pf_int_cover'), val(r, 'cur_icr') as number);
    near(val(r, 'pf_dscr'), val(r, 'cur_dscr') as number);
  });

  it('bullet repayment keeps exposure flat to maturity and puts principal in the final year only', () => {
    const r = run(withCredit({ f_amort: 0, f_tenor: 3 }));
    expect(val(r, 'e1_ead')).toBe(8000);
    expect(val(r, 'e3_ead')).toBe(8000);
    expect(val(r, 'e4_ead')).toBe(0);
    expect(val(r, 'y1_prin_frac')).toBe(0);
    expect(val(run(withCredit({ f_amort: 0, f_tenor: 1 })), 'y1_prin_frac')).toBe(1);
  });

  it('a one-year loan has lifetime ECL equal to 12-month ECL', () => {
    const r = run(withCredit({ f_tenor: 1 }));
    near(val(r, 'ecl_life'), val(r, 'ecl12') as number);
  });

  it('zero interest rate gives a discount factor of 1', () => {
    const r = run(withCredit({ f_rate: 0 }));
    expect(val(r, 'e1_df')).toBe(1);
    expect(val(r, 'e10_df')).toBe(1);
  });

  it('applies parameter overrides and ignores unknown ones', () => {
    const r = run(sampleCompany(), sanitizeOverrides({ pd_mult: 2, nonsense: 5, w_quant: Number.NaN }));
    near(val(r, 'pd12'), 0.1);
    const clipped = sanitizeOverrides({ w_quant: 5, qual_default: 0.5 });
    expect(clipped.w_quant).toBe(1);
    expect(clipped.qual_default).toBe(1);
    expect(sanitizeOverrides({ w_quant: 0.7 })).toEqual({});
  });

  it('marks the rating provisional while qualitative factors are unscored', () => {
    const base = sampleCompany();
    const c: Company = { ...base, credit: { v: { ...base.credit!.v, q1: 0 }, reason: '' } };
    delete c.credit!.v.q1;
    delete c.credit!.v.q2;
    const r = run(c);
    expect(val(r, 'q_unscored')).toBe(2);
    expect(val(r, 'q1_e')).toBe(3);
  });

  it('gives n.m. everywhere that matters, and no errors, for a company with no financial data', () => {
    const c: Company = { ...emptyCompany(), credit: { v: { f_amount: 1000, f_funded: 1000, f_rate: 0.3 }, reason: '' } };
    const r = run(c);
    expect(r.year).toBeNull();
    expect(val(r, 'quant')).toBeNull();
    expect(val(r, 'grade')).toBeNull();
    expect(val(r, 'ecl')).toBeNull();
    expect(val(r, 'pf_lev')).toBeNull();
    expect(val(r, 'ck_lev')).toBeNull();
    expect(val(r, 'ead')).toBe(1000);
    expect(val(r, 'sol_pass')).toBeNull();
  });

  it('gives n.m. loss figures for a zero exposure and never throws', () => {
    const r = run(withCredit({ f_amount: 0, f_funded: 0 }));
    expect(val(r, 'ead')).toBe(0);
    expect(val(r, 'lgd')).toBeNull();
    expect(val(r, 'ecl')).toBeNull();
    expect(CALCS.length).toBeGreaterThan(100);
    expect(CALC_BY_KEY.ecl).toBeDefined();
  });

  it('uses only the latest year with data', () => {
    const base = sampleCompany();
    const c: Company = { ...base, years: [...base.years, 2026], data: { ...base.data, '2026': {} } };
    const r = run(c);
    expect(r.year).toBe(2025);
  });
});

describe('credit input sanitising', () => {
  it('drops unknown keys, clamps and rounds', () => {
    const out = sanitizeCreditData({ v: { f_tenor: 99, dpd: 12.6, junk: 1, f_rate: 'x', override: -9, col1_type: 3.2 }, reason: 'because' });
    expect(out?.v).toEqual({ f_tenor: 10, dpd: 13, override: -3, col1_type: 3 });
    expect(out?.reason).toBe('because');
    expect(sanitizeCreditData(null)).toBeUndefined();
    expect(sanitizeCreditData({})?.v).toEqual({});
  });
});

describe('risk weight provenance (read from the CBN Guidance Notes in Phase 3)', () => {
  it('the 100% corporate risk weight is a CBN rule that cites its document, section and read date', () => {
    const rw = LEAF_BY_ID.rw;
    expect(rw.value).toBe(1);
    expect(SCALAR_BY_KEY.rw.basis).toBe('cbn');
    expect(SCALAR_BY_KEY.rw.source).toContain('Guidance Notes on the Calculation of Capital Requirement for Credit Risk');
    expect(SCALAR_BY_KEY.rw.source).toContain('s. 3.6');
    expect(SCALAR_BY_KEY.rw.asOf).toContain('2026-11-11');
  });

  it('the sector trigger note flags the 20% industry trigger in the same guidance notes', () => {
    expect(SCALAR_BY_KEY.cbn_sector.source).toContain('s. 3.11(d)');
  });
});

describe('the assessed year is the latest year with revenue (found on real data: Meyer Plc)', () => {
  const partial = () => {
    const c = sampleCompany();
    const last = String(c.years[c.years.length - 1]);
    const d = { ...c.data[last] };
    for (const k of ['revenue', 'cogs', 'opex', 'other_op_income', 'tax', 'ni_reported']) delete d[k];
    return { c: { ...c, data: { ...c.data, [last]: d } }, lastYear: c.years[c.years.length - 1], priorYear: c.years[c.years.length - 2] };
  };

  it('is the last year when it has revenue, as before', () => {
    const c = sampleCompany();
    const an = analyze(c);
    expect(latestIndex(an)).toBe(c.years.length - 1);
    expect(latestDataIndex(an)).toBe(c.years.length - 1);
  });
  it('skips a latest year that has a balance sheet but no revenue', () => {
    const { c } = partial();
    const an = analyze(c);
    expect(latestDataIndex(an)).toBe(c.years.length - 1);
    expect(latestIndex(an)).toBe(c.years.length - 2);
  });
  it('falls back to the latest year with data when no year has revenue, and to -1 with no data', () => {
    const c = sampleCompany();
    const bare = { ...c, data: Object.fromEntries(c.years.map((y) => { const d = { ...c.data[String(y)] }; delete d.revenue; return [String(y), d]; })) };
    expect(latestIndex(analyze(bare))).toBe(c.years.length - 1);
    expect(latestIndex(analyze(emptyCompany('x')))).toBe(-1);
  });
  it('scores the credit rating on that year, with no n.m. factors from the missing income statement', () => {
    const { c, priorYear } = partial();
    const an = analyze(c);
    const r = runCredit(c, an);
    expect(r.year).toBe(priorYear);
    const whole = sampleCompany();
    const wholeResult = runCredit({ ...whole, years: whole.years.slice(0, -1), data: Object.fromEntries(whole.years.slice(0, -1).map((y) => [String(y), whole.data[String(y)]])) }, analyze({ ...whole, years: whole.years.slice(0, -1), data: Object.fromEntries(whole.years.slice(0, -1).map((y) => [String(y), whole.data[String(y)]])) }));
    expect(r.values.quant).toBe(wholeResult.values.quant);
  });
});
