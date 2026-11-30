import { describe, expect, it } from 'vitest';
import { fmtCalc } from '../src/credit/format';
import { analyze } from '../src/engine/analyze';
import { emptyCompany } from '../src/engine/company';
import { fmtMetric } from '../src/engine/format';
import { sampleCompany, samplePeers } from '../src/engine/sample';
import type { Company } from '../src/engine/types';
import { parseExtraction } from '../src/extract/parse';
import { setBatch } from '../src/extract/stage';
import { normalizeCompany } from '../src/io/backup';
import { runAppraisal } from '../src/appraisal/run';
import { effective, INDICATOR_BY_KEY } from '../src/macro/indicators';
import { buildCreditMemo } from '../src/memo/build';
import { buildInvestmentMemo } from '../src/memo/investment';
import { buildDocx } from '../src/memo/docx';
import { MAX_NOTE, sanitizeMemoNotes } from '../src/memo/sanitize';
import type { Block, MemoDoc } from '../src/memo/types';
import { GEM_FACTORS, V_CALC_BY_KEY } from '../src/valuation/defs';
import { runValuation } from '../src/valuation/run';

const TODAY = '2026-11-19';
const dec = new TextDecoder();
const near = (a: number | null | undefined, b: number, d = 6) => expect(Math.abs((a as number) - b)).toBeLessThan(Math.pow(10, -d));

const V = { g1: 0.2, g2: 0.15, g3: 0.12, g4: 0.1, g5: 0.08, m1: 0.1, m2: 0.11, m3: 0.12, m4: 0.12, m5: 0.12, tax: 0.3, da_pct: 0.035, capex_pct: 0.06, nwc_pct: 0.15, tg: 0.06, wacc_in: 0.2, price: 3, shares: 1000 };
function demo(extra: Partial<Company> = {}): Company {
  return {
    ...sampleCompany(),
    valuation: { v: V, text: { px_source: 'NGX close', px_asof: '2026-11-18' } },
    memo: { preparedBy: 'A. Analyst', reviewedBy: '', approvedBy: '', version: '', purpose: '', strengths: '', risks: '', conditions: '', recommendation: '', thesis: 'Cash generative compounder.', valuationView: 'Fair at current price.', invRisks: 'FX and input costs.', invRecommendation: 'Hold.' },
    ...extra,
  };
}
const memoOf = (c: Company, companies?: Company[]) => buildInvestmentMemo({ company: c, analysis: analyze(c), today: TODAY, companies });
// The body of the memo, after the cover page (which has its own tests).
const body = (d: MemoDoc) => d.blocks.slice(d.blocks.findIndex((b) => b.kind === 'pagebreak') + 1);
const tables = (d: MemoDoc) => body(d).filter((b): b is Extract<Block, { kind: 'table' }> => b.kind === 'table');
const flat = (d: MemoDoc) => JSON.stringify(d);
const bullets = (d: MemoDoc) => d.blocks.filter((b): b is Extract<Block, { kind: 'bullets' }> => b.kind === 'bullets').flatMap((b) => b.items).join(' | ');

describe('investment memo', () => {
  const c = demo();
  const a = analyze(c);
  const r = runValuation(c, a);
  const peers = samplePeers();
  const d = memoOf(c, [c, ...peers]);
  const f = (k: string) => fmtCalc(V_CALC_BY_KEY[k].fmt, r.values[k] ?? null);

  it('has the eleven sections in order', () => {
    const heads = d.blocks.filter((b): b is Extract<Block, { kind: 'heading' }> => b.kind === 'heading' && b.level === 1).map((b) => b.text);
    expect(heads).toEqual(['1. Summary and recommendation', '2. Financial summary', '3. Valuation assumptions', '4. Discounted cash flow', '5. Sensitivity', '6. Return on capital and DCF checks', '7. Market comparison', '8. Cash flow screen', '9. Red flags for 2025', '10. Analyst commentary', '11. Basis of preparation']);
    expect(d.title).toMatch(/Investment memorandum: Demo Foods/);
    expect(d.subtitle).toMatch(/DRAFT.*A\. Analyst.*end of 2025/);
  });

  it('shows the DCF headline figures exactly as the Valuation tab computes them', () => {
    const t = tables(d)[0];
    const get = (name: string) => t.rows.find((x) => x[0] === name)![1];
    expect(get('Equity value (DCF)')).toBe(f('eq_value'));
    expect(get('Equity value per share (DCF)')).toBe(f('per_share'));
    expect(get('Market value of equity')).toBe(f('mkt_cap'));
    expect(get('Share price')).toMatch(/^3\.00 \(as of 2026-11-18\)$/);
    expect(r.values.eq_value).not.toBeNull();
  });

  it('lays out the forecast and the bridge from the same cash flows', () => {
    const dcf = tables(d).find((x) => x.rows[0]?.[0] === 'Revenue' && x.head[1] === '2025 actual')!;
    expect(dcf.head).toEqual(['NGN millions', '2025 actual', '2026F', '2027F', '2028F', '2029F', '2030F']);
    const fcff = dcf.rows.find((x) => x[0] === 'Free cash flow to the firm')!;
    expect(fcff.slice(2)).toEqual([1, 2, 3, 4, 5].map((n) => f(`fcff_${n}`)));
    expect(fcff[1]).toBe('');
    const bridge = tables(d).find((x) => x.rows[0]?.[0] === V_CALC_BY_KEY.sum_pv.label)!;
    expect(bridge.rows.find((x) => x[0] === 'Less net debt')![1]).toBe(fmtMetric('money', a.metrics.net_debt[3]));
    const v = r.values;
    near(v.eq_value, (v.ev as number) - (a.metrics.net_debt[3] as number) - (v.claims as number) + (v.xassets as number), 6);
  });

  it('prints both sensitivity grids with the base case in the middle', () => {
    const grids = tables(d).filter((x) => x.head[0] === 'Discount rate / terminal growth');
    expect(grids).toHaveLength(2);
    expect(grids[0].rows).toHaveLength(5);
    expect(grids[0].head.slice(1)).toEqual([0, 1, 2, 3, 4].map((n) => f(`sg_${n}`)));
    expect(grids[0].rows[2][3]).toBe(f('eq_value'));
    expect(grids[1].rows[2][3]).toBe(f('per_share'));
  });

  it('shows the analyst inputs as typed', () => {
    const t = tables(d).find((x) => x.head[0] === 'Forecast driver')!;
    expect(t.head.slice(1)).toEqual(['2026', '2027', '2028', '2029', '2030']);
    expect(t.rows[0].slice(1)).toEqual(['20%', '15%', '12%', '10%', '8%']);
    expect(t.rows[1][1]).toBe('10%');
    const rate = tables(d).find((x) => x.head[0] === 'Discount rate')!;
    expect(rate.rows).toHaveLength(2);
    expect(rate.rows[0][1]).toBe('20%');
    expect(rate.rows[1]).toEqual(['Discount rate in use', '20.00%']);
    expect(rate.note).toBe('The discount rate was typed in directly.');
  });

  it('places the company in the screen and lists every factor', () => {
    const rows = tables(d).find((x) => x.head[0] === 'Factor' && x.head[2] === 'Score (1 to 5)')!;
    expect(rows.rows).toHaveLength(GEM_FACTORS.length);
    const summary = tables(d)[0].rows.find((x) => x[0] === 'Place in the screen')![1];
    expect(summary).toMatch(/^\d=? of \d ranked$|^Not ranked/);
    expect(flat(d)).toMatch(/Score [\d.]+ out of 100/);
  });

  it('copies the analyst notes unchanged and marks empty ones to be completed', () => {
    const s = flat(d);
    for (const t of ['Cash generative compounder.', 'Fair at current price.', 'FX and input costs.', 'Hold.']) expect(s).toContain(t);
    const blank = flat(memoOf(demo({ memo: undefined })));
    expect((blank.match(/To be completed by the analyst/g) ?? []).length).toBe(4);
  });

  it('says what is missing when nothing has been entered for the valuation', () => {
    const g = bullets(memoOf(demo({ valuation: undefined })));
    expect(g).toMatch(/The DCF is not complete/);
    expect(g).toMatch(/No share price and share count/);
    const e = flat(memoOf(demo({ valuation: undefined })));
    expect(e).toContain('n.m.');
  });

  it('keeps unaccepted PDF figures out and says they are waiting', () => {
    const pending = setBatch(demo(), parseExtraction({ unit: 'millions', periods: [{ year: 2025, values: [{ key: 'revenue', value: 123456789 }] }] }, { fileName: 'x.pdf', model: 'm', companyUnit: 'millions' }));
    const m = memoOf(pending);
    expect(flat(m)).not.toContain('123,456,789');
    expect(bullets(m)).toMatch(/1 figures read from a PDF are still waiting/);
  });

  it('is one short paragraph when no figures have been entered, and builds into a valid .docx otherwise', () => {
    expect(memoOf(emptyCompany('Nothing yet')).blocks).toHaveLength(1);
    const bytes = buildDocx(d, 'BankerLens draft');
    expect(dec.decode(bytes.subarray(0, 2))).toBe('PK');
    expect(bytes.length).toBeGreaterThan(5000);
  });

  it('does not change the credit memo', () => {
    const credit = buildCreditMemo({ company: demo(), analysis: analyze(demo()), today: TODAY });
    expect(credit.title).toMatch(/^Credit memorandum/);
    expect(flat(credit)).not.toContain('Cash generative compounder.');
  });
});

describe('investment notes storage', () => {
  it('keeps the four investment notes, caps them, and survives a backup', () => {
    const s = sanitizeMemoNotes({ thesis: 'x'.repeat(MAX_NOTE + 9), valuationView: 'v', invRisks: 'r', invRecommendation: 'h' });
    expect(s!.thesis).toHaveLength(MAX_NOTE);
    expect([s!.valuationView, s!.invRisks, s!.invRecommendation]).toEqual(['v', 'r', 'h']);
    const c = demo();
    expect(normalizeCompany(JSON.parse(JSON.stringify(c))).memo).toEqual(c.memo);
  });
});

describe('investment memo: Treasury bill section', () => {
  const appraisal = { v: { horizon: 2, b_rate: 0.1, b_basis: 1, b_tax: 0.1 }, flows: { '0': -100, '1': 60, '2': 60 }, text: { b_source: 'CBN auction', b_asof: '2026-11-18' } };
  const heads = (d: MemoDoc) => d.blocks.filter((b) => b.kind === 'heading' && b.level === 1).map((b) => (b as { text: string }).text);

  it('is left out, and the numbering unchanged, when no cash flows were entered', () => {
    const d = memoOf(demo());
    expect(heads(d).filter((h) => /Treasury/.test(h))).toEqual([]);
    expect(heads(d).slice(-3)).toEqual(['9. Red flags for 2025', '10. Analyst commentary', '11. Basis of preparation']);
    const only = memoOf(demo({ appraisal: { v: { b_rate: 0.1 }, flows: {}, text: {} } }));
    expect(heads(only).filter((h) => /Treasury/.test(h))).toEqual([]);
  });
  it('is added as section 9 and the later sections move down by one', () => {
    const d = memoOf(demo({ appraisal }));
    expect(heads(d).slice(-4)).toEqual(['9. Return against Treasury bills', '10. Red flags for 2025', '11. Analyst commentary', '12. Basis of preparation']);
  });
  it('shows the same figures as the Business or T-bills tab, and cites the rate source', () => {
    const c = demo({ appraisal });
    const d = memoOf(c);
    const t = tables(d).find((x) => x.head[0] === 'Item' && x.rows.some((r) => r[0] === 'Treasury bill return, after tax'))!;
    expect(t).toBeTruthy();
    const res = runAppraisal(c.appraisal, effective(INDICATOR_BY_KEY.tbill_364, undefined, TODAY), TODAY);
    expect(t.rows.find((r) => r[0] === 'Treasury bill return, after tax')![1]).toBe(`${(res.benchmark! * 100).toFixed(2)}%`);
    expect(t.rows.find((r) => r[0] === 'Business IRR')![1]).toBe(`${(res.irr!.value! * 100).toFixed(2)}%`);
    const flows = tables(d).find((x) => x.head[0] === 'Year')!;
    expect(flows.rows.map((r) => r[0])).toEqual(['Year 0 (today)', 'Year 1', 'Year 2']);
    expect(flows.note).toMatch(/CBN auction/);
    expect(flows.note).toMatch(/2026-11-18/);
  });
  it('gives no recommendation and still builds a valid Word file', () => {
    const d = memoOf(demo({ appraisal }));
    expect(bullets(d)).not.toMatch(/\b(you should|we recommend|invest in|buy)\b/i);
    const bytes = buildDocx(d, 'draft');
    expect(bytes.length).toBeGreaterThan(1000);
    expect(dec.decode(bytes).includes('PK')).toBe(true);
  });
});
