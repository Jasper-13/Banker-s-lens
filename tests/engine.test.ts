import { describe, expect, it } from 'vitest';
import {
  analyze,
  collectRefs,
  emptyCompany,
  FIELD_BY_KEY,
  FIELDS,
  FLAG_RULES,
  METRIC_BY_KEY,
  METRICS,
  parseNum,
  removeEdgeYear,
  addYearAfter,
  addYearBefore,
  setValue,
} from '../src/engine';
import { sampleCompany } from '../src/engine/sample';
import { EXCEL_FORMATS, fmtMetric } from '../src/engine/format';

const sample = sampleCompany();
const a = analyze(sample);
const at = (key: string, year: number) => a.metrics[key][sample.years.indexOf(year)];

describe('definitions are internally consistent', () => {
  it('has unique field and metric keys', () => {
    expect(new Set(FIELDS.map((x) => x.key)).size).toBe(FIELDS.length);
    expect(new Set(METRICS.map((x) => x.key)).size).toBe(METRICS.length);
  });

  it('metrics only reference known fields and EARLIER metrics', () => {
    const seen = new Set<string>();
    for (const def of METRICS) {
      const refs = collectRefs(def.expr);
      for (const fk of refs.fields) expect(FIELD_BY_KEY[fk], `${def.key} -> field ${fk}`).toBeDefined();
      for (const mk of refs.metrics) expect(seen.has(mk), `${def.key} -> metric ${mk} must be defined earlier`).toBe(true);
      seen.add(def.key);
    }
  });

  it('flag rules point at real metrics and have unique ids', () => {
    expect(new Set(FLAG_RULES.map((r) => r.id)).size).toBe(FLAG_RULES.length);
    for (const r of FLAG_RULES) expect(METRIC_BY_KEY[r.metric], r.id).toBeDefined();
  });
});

describe('sample company arithmetic', () => {
  it('balances in every year and reconciles to reported profit', () => {
    for (const y of sample.years) {
      expect(at('balance_gap', y)).toBeCloseTo(0, 6);
      expect(at('net_income', y)).toBeCloseTo(sample.data[String(y)].ni_reported, 6);
    }
  });

  it('computes statement lines correctly (2025, hand-checked)', () => {
    expect(at('gross_profit', 2025)).toBe(23600);
    expect(at('ebit', 2025)).toBe(9400);
    expect(at('ebitda', 2025)).toBe(12800);
    expect(at('pbt', 2025)).toBe(2950);
    expect(at('total_assets', 2025)).toBe(79000);
    expect(at('total_debt', 2025)).toBe(32930);
    expect(at('net_debt', 2025)).toBe(30530);
    expect(at('fcf', 2025)).toBe(-3400);
  });

  it('computes ratios correctly (2025, hand-checked)', () => {
    expect(at('current_ratio', 2025)).toBeCloseTo(39700 / 42300, 10);
    expect(at('interest_cover', 2025)).toBeCloseTo(9400 / 7100, 10);
    expect(at('dscr', 2025)).toBeCloseTo(12800 / 12200, 10);
    expect(at('cash_dscr', 2025)).toBeCloseTo((5600 + 7100) / 12200, 10);
    expect(at('net_debt_to_ebitda', 2025)).toBeCloseTo(30530 / 12800, 10);
    expect(at('revenue_growth', 2025)).toBeCloseTo(98500 / 84000 - 1, 10);
  });

  it('uses average balances when a prior year exists, closing balance otherwise', () => {
    expect(at('roe', 2022)).toBeCloseTo(4410 / 14000, 10); // first year: closing equity
    expect(at('roe', 2023)).toBeCloseTo(3815 / ((14000 + 16615) / 2), 10);
    expect(at('dso', 2025)).toBeCloseTo((((12500 + 14600) / 2) / 98500) * 365, 10);
  });

  it("computes Altman Z'' (2025, hand-checked)", () => {
    const x1 = (39700 - 42300) / 79000;
    const x2 = 14470 / 79000;
    const x3 = 9400 / 79000;
    const x4 = 19270 / 59730;
    expect(at('altman_z', 2025)).toBeCloseTo(6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4, 10);
  });

  it('leaves growth empty in the first year', () => {
    expect(at('revenue_growth', 2022)).toBeNull();
    expect(at('ebitda_growth', 2022)).toBeNull();
  });
});

describe('flags', () => {
  const hit = (id: string, year: number) => a.flags.some((h) => h.ruleId === id && h.year === year);

  it('fires the stressed-story flags and not the clean ones', () => {
    expect(hit('interest_cover_low', 2025)).toBe(true); // 1.32x
    expect(hit('interest_cover_low', 2022)).toBe(false); // 5.07x
    expect(hit('dscr_low', 2025)).toBe(true);
    expect(hit('cash_dscr_low', 2024)).toBe(true);
    expect(hit('current_low', 2024)).toBe(true);
    expect(hit('current_low', 2022)).toBe(false);
    expect(hit('fcf_negative', 2023)).toBe(true);
    expect(hit('z_grey', 2025)).toBe(true);
    expect(hit('z_distress', 2025)).toBe(false);
  });

  it('raises no data-quality flags on the clean sample', () => {
    expect(a.flags.filter((h) => h.ruleId === 'balance_gap' || h.ruleId === 'ni_mismatch')).toHaveLength(0);
  });

  it('catches a bad balance sheet and a profit mismatch', () => {
    let c = setValue(sample, 2025, 'cash', 3400); // +1000 on assets
    c = setValue(c, 2025, 'ni_reported', 1500);
    const r = analyze(c);
    expect(r.flags.some((h) => h.ruleId === 'balance_gap' && h.year === 2025)).toBe(true);
    expect(r.flags.some((h) => h.ruleId === 'ni_mismatch' && h.year === 2025)).toBe(true);
  });
});

describe('blank handling', () => {
  it('shows n.m. for everything in a year with no data', () => {
    const c = addYearAfter(sample); // 2026 empty
    const r = analyze(c);
    for (const def of METRICS) expect(r.metrics[def.key][4], def.key).toBeNull();
    expect(r.hasData[4]).toBe(false);
  });

  it('treats a blank line as zero inside a year that has data', () => {
    const c = emptyCompany('Test');
    const y = c.years[3];
    let t = setValue(c, y, 'revenue', 1000);
    t = setValue(t, y, 'cogs', 600);
    const r = analyze(t);
    expect(r.metrics.gross_profit[3]).toBe(400);
    expect(r.metrics.total_assets[3]).toBe(0);
    expect(r.metrics.current_ratio[3]).toBeNull(); // 0 / 0 is not meaningful
  });

  it('skips the reported-profit check when reported profit is blank', () => {
    const c = emptyCompany('Test');
    const y = c.years[3];
    const t = setValue(setValue(c, y, 'revenue', 1000), y, 'cogs', 600);
    expect(analyze(t).metrics.ni_gap_pct[3]).toBeNull();
  });

  it('does not compute growth across a year with no data', () => {
    const c = emptyCompany('Test');
    const [y0, y1] = [c.years[2], c.years[3]];
    let t = setValue(c, y1, 'revenue', 1200); // y0 left empty
    expect(analyze(t).metrics.revenue_growth[3]).toBeNull();
    t = setValue(t, y0, 'revenue', 1000);
    expect(analyze(t).metrics.revenue_growth[3]).toBeCloseTo(0.2, 10);
  });
});

describe('company helpers', () => {
  it('keeps years consecutive when adding and removing edges', () => {
    let c = emptyCompany('T');
    const first = c.years[0];
    c = addYearBefore(c);
    expect(c.years[0]).toBe(first - 1);
    c = removeEdgeYear(c, 'first');
    c = removeEdgeYear(c, 'last');
    expect(c.years).toHaveLength(3);
    for (let i = 1; i < c.years.length; i++) expect(c.years[i]).toBe(c.years[i - 1] + 1);
  });

  it('never removes the last remaining year', () => {
    let c = emptyCompany('T');
    for (let i = 0; i < 10; i++) c = removeEdgeYear(c, 'last');
    expect(c.years).toHaveLength(1);
  });
});

describe('parseNum', () => {
  it('parses common spreadsheet number styles', () => {
    expect(parseNum('1,234')).toBe(1234);
    expect(parseNum('(1,234)')).toBe(-1234);
    expect(parseNum('-1234.5')).toBe(-1234.5);
    expect(parseNum(' NGN 1,200 ')).toBe(1200);
    expect(parseNum('₦2,000')).toBe(2000);
    expect(parseNum('')).toBeNull();
    expect(parseNum('-')).toBeNull();
    expect(parseNum('abc')).toBeUndefined();
    expect(parseNum('1.2.3')).toBeUndefined();
  });
});

describe('a part-filled year (found on real data: Meyer Plc, December 2025)', () => {
  // Year 2 has a balance sheet and some cash flow lines but no income statement lines at all.
  const partial = () => {
    const c = sampleCompany();
    const last = c.years[c.years.length - 1];
    const d = { ...c.data[String(last)] };
    for (const k of ['revenue', 'cogs', 'opex', 'other_op_income', 'tax', 'ni_reported']) delete d[k];
    d.finance_income = 345300;
    d.finance_costs = 171;
    d.da = 64065;
    return { c: { ...c, data: { ...c.data, [String(last)]: d } }, last };
  };

  it('shows n.m. for every profit figure instead of made-up ones', () => {
    const { c, last } = partial();
    const an = analyze(c);
    const i = c.years.indexOf(last);
    for (const k of ['gross_profit', 'ebit', 'ebitda', 'pbt', 'net_income', 'revenue_growth', 'interest_cover', 'net_debt_to_ebitda', 'effective_tax', 'cash_conversion'])
      if (an.metrics[k]) expect(an.metrics[k][i], k).toBeNull();
  });

  it('raises no flag in that year from the missing income statement', () => {
    const { c, last } = partial();
    const flags = analyze(c).flags.filter((f) => f.year === last);
    const text = flags.map((f) => `${f.ruleId} ${f.label}`).join(' | ');
    expect(text).not.toMatch(/revenue declined|interest cover|ebit/i);
  });

  it('still computes what the balance sheet supports', () => {
    const { c, last } = partial();
    const an = analyze(c);
    const i = c.years.indexOf(last);
    expect(an.metrics.current_ratio[i]).not.toBeNull();
    expect(an.metrics.net_debt[i]).not.toBeNull();
  });

  it('keeps earlier years unchanged', () => {
    const { c } = partial();
    const before = analyze(sampleCompany());
    const after = analyze(c);
    for (const k of ['gross_profit', 'ebit', 'net_income'])
      for (let i = 0; i < c.years.length - 1; i++) expect(after.metrics[k][i]).toBe(before.metrics[k][i]);
  });

  it('treats a typed 0 as a real revenue of zero, not as missing', () => {
    const c = sampleCompany();
    const last = c.years[c.years.length - 1];
    const d: Record<string, number> = { ...c.data[String(last)], revenue: 0 };
    const an = analyze({ ...c, data: { ...c.data, [String(last)]: d } });
    const i = c.years.indexOf(last);
    expect(an.metrics.gross_profit[i]).toBe(-(d.cogs ?? 0));
    expect(an.metrics.revenue_growth[i]).toBe(-1);
  });
});

describe('cash quality, interest-income dependence and net cash display (found on real data: Meyer Plc)', () => {
  const withRelated = (related: number | undefined, finIncome?: number) => {
    const c = sampleCompany();
    const last = String(c.years[c.years.length - 1]);
    const d: Record<string, number> = { ...c.data[last] };
    if (related === undefined) delete d.cash_related;
    else d.cash_related = related;
    if (finIncome !== undefined) d.finance_income = finIncome;
    const next = { ...c, data: { ...c.data, [last]: d } };
    return { an: analyze(next), i: c.years.length - 1 };
  };

  it('shows n.m., not 0%, when the related-party memo line is blank', () => {
    const { an, i } = withRelated(undefined);
    expect(an.metrics.related_cash_share[i]).toBeNull();
    expect(an.metrics.cash_ratio_ex_related[i]).toBeNull();
    expect(an.flags.some((f) => f.ruleId === 'related_cash_high')).toBe(false);
  });
  it('works out the share and the cash ratio without that cash', () => {
    const c = sampleCompany();
    const cash = c.data[String(c.years[c.years.length - 1])].cash ?? 0;
    const { an, i } = withRelated(Math.round(cash * 0.75));
    const share = an.metrics.related_cash_share[i]!;
    expect(share).toBeCloseTo(0.75, 2);
    const full = an.metrics.cash_ratio[i]!;
    expect(an.metrics.cash_ratio_ex_related[i]!).toBeCloseTo(full * (1 - share), 6);
  });
  it('raises the related-party cash flag above half, and not at or below it', () => {
    const c = sampleCompany();
    const cash = c.data[String(c.years[c.years.length - 1])].cash ?? 0;
    const high = withRelated(cash * 0.8);
    expect(high.an.flags.some((f) => f.ruleId === 'related_cash_high' && f.year === c.years[c.years.length - 1])).toBe(true);
    const low = withRelated(cash * 0.5);
    expect(low.an.flags.some((f) => f.ruleId === 'related_cash_high')).toBe(false);
  });
  it('flags finance income above half of profit before tax, and is n.m. when profit before tax is not positive', () => {
    const c = sampleCompany();
    const i = c.years.length - 1;
    const base = analyze(c);
    const pbt = base.metrics.pbt[i]!;
    const x = pbt - (c.data[String(c.years[i])].finance_income ?? 0); // profit before tax without finance income
    expect(x).toBeGreaterThan(0);
    const high = withRelated(undefined, Math.round(2 * x)); // finance income of 2x gives a share of two thirds
    expect(high.an.metrics.fin_income_share_pbt[i]!).toBeGreaterThan(0.5);
    expect(high.an.flags.some((f) => f.ruleId === 'interest_income_dependence')).toBe(true);
    const loss = withRelated(undefined, -(pbt * 10));
    expect(loss.an.metrics.fin_income_share_pbt[i]).toBeNull();
  });
  it('shows a negative net debt to EBITDA as Net cash', () => {
    expect(fmtMetric('xnc', -5.88)).toBe('Net cash');
    expect(fmtMetric('xnc', 2.394)).toBe('2.39x');
    expect(fmtMetric('xnc', 0)).toBe('0.00x');
    expect(fmtMetric('xnc', null)).toBe('n.m.');
    expect(METRIC_BY_KEY.net_debt_to_ebitda.fmt).toBe('xnc');
    expect(EXCEL_FORMATS.xnc).toContain('Net cash');
  });
});
