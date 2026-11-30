import { describe, expect, it } from 'vitest';
import { fmtCalc } from '../src/credit/format';
import { runCredit } from '../src/credit/run';
import { analyze } from '../src/engine/analyze';
import { emptyCompany } from '../src/engine/company';
import { fmtMetric, fmtMoney } from '../src/engine/format';
import { sampleCompany } from '../src/engine/sample';
import type { Company } from '../src/engine/types';
import { parseExtraction } from '../src/extract/parse';
import { setBatch } from '../src/extract/stage';
import { normalizeCompany } from '../src/io/backup';
import { runScenarios } from '../src/scenario/run';
import { SUMMARY, summaryValue } from '../src/scenario/summary';
import { buildCreditMemo } from '../src/memo/build';
import { buildInvestmentMemo } from '../src/memo/investment';
import { buildDocx, esc } from '../src/memo/docx';
import { MAX_NOTE, sanitizeMemoNotes } from '../src/memo/sanitize';
import { crc32, zip } from '../src/memo/zip';
import type { Block, MemoDoc } from '../src/memo/types';

const TODAY = '2026-11-19';
const dec = new TextDecoder();

function demo(extra: Partial<Company> = {}): Company {
  return {
    ...sampleCompany(),
    credit: { v: { f_type: 1, f_amount: 2000, f_funded: 1500, f_tenor: 5, f_amort: 1, f_rate: 0.28, col1_type: 1, col1_value: 3000, q1: 3, q2: 4, q3: 3, q4: 4 }, reason: '' },
    memo: { preparedBy: 'A. Analyst', reviewedBy: '', approvedBy: '', version: '', purpose: 'Working capital for imports.', strengths: '', risks: 'FX exposure.', conditions: '', recommendation: 'Approve subject to conditions.', thesis: '', valuationView: '', invRisks: '', invRecommendation: '' },
    ...extra,
  };
}
const memoOf = (c: Company, macro = {}) => buildCreditMemo({ company: c, analysis: analyze(c), today: TODAY, macro });
const tables = (d: MemoDoc) => d.blocks.filter((b): b is Extract<Block, { kind: 'table' }> => b.kind === 'table');
const flat = (d: MemoDoc) => JSON.stringify(d);

/** Read a zip back: names, stored data and a check of every CRC against its data. */
function unzip(bytes: Uint8Array): Record<string, Uint8Array> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  expect(dv.getUint32(eocd, true)).toBe(0x06054b50);
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out: Record<string, Uint8Array> = {};
  for (let i = 0; i < n; i++) {
    expect(dv.getUint32(p, true)).toBe(0x02014b50);
    const crc = dv.getUint32(p + 16, true);
    const size = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const dataAt = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = bytes.subarray(dataAt, dataAt + size);
    expect(crc32(data)).toBe(crc);
    out[name] = data;
    p += 46 + nameLen;
  }
  return out;
}

/** A crude well-formedness check: every opening tag is closed in order. */
function balanced(xml: string): boolean {
  const stack: string[] = [];
  for (const m of xml.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) {
    if (m[3]) continue;
    if (m[1]) {
      if (stack.pop() !== m[2]) return false;
    } else stack.push(m[2]);
  }
  return stack.length === 0;
}

describe('zip and Word writer', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it('writes a zip that reads back with the same names, data and checksums', () => {
    const files = [{ name: 'a.txt', data: new TextEncoder().encode('hello') }, { name: 'dir/₦.xml', data: new TextEncoder().encode('<x/>'.repeat(5000)) }];
    const back = unzip(zip(files));
    expect(Object.keys(back)).toEqual(['a.txt', 'dir/₦.xml']);
    expect(dec.decode(back['a.txt'])).toBe('hello');
    expect(back['dir/₦.xml'].length).toBe(20000);
  });

  it('escapes markup and drops characters XML cannot hold', () => {
    expect(esc('A & B <c> "d" \u0001\u0008x')).toBe('A &amp; B &lt;c&gt; &quot;d&quot; x');
    expect(esc('₦ é 中')).toBe('₦ é 中');
  });

  it('makes a well formed .docx with every part and a footer page number', () => {
    const doc: MemoDoc = { title: 'T & <Co>', subtitle: 'S', blocks: [{ kind: 'heading', level: 1, text: 'H' }, { kind: 'para', text: 'a\tb\nline two' }, { kind: 'bullets', items: ['x', 'y'] }, { kind: 'table', head: ['A', 'B'], rows: [['1', '2'], ['3']], align: ['l', 'r'], note: 'n' }] };
    const parts = unzip(buildDocx(doc, 'Footer text'));
    expect(Object.keys(parts).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/footer1.xml', 'word/styles.xml']);
    for (const [name, data] of Object.entries(parts)) expect([name, balanced(dec.decode(data))]).toEqual([name, true]);
    const xml = dec.decode(parts['word/document.xml']);
    expect(xml).toContain('T &amp; &lt;Co&gt;');
    expect(xml).toContain('<w:tab/>');
    expect((xml.match(/<w:tr>/g) ?? []).length).toBe(3);
    expect(xml.match(/<w:tc>/g)?.length).toBe(6);
    expect(xml).toContain('w:jc w:val="right"');
    expect(dec.decode(parts['word/footer1.xml'])).toMatch(/PAGE/);
  });
});

describe('credit memo content', () => {
  const c = demo();
  const a = analyze(c);
  const d = memoOf(c);

  it('has the twelve sections in order', () => {
    const heads = d.blocks.filter((b): b is Extract<Block, { kind: 'heading' }> => b.kind === 'heading' && b.level === 1).map((b) => b.text);
    expect(heads).toEqual(['1. Request and recommendation', '2. Financial summary', '3. Internal rating', '4. Repayment capacity with the new facility', '5. Security, expected loss and IFRS 9', '6. CBN rules and bank policy checks', '7. Pricing and return', '8. Red flags for 2025', '9. Stress scenarios', '10. Economic backdrop', '11. Analyst commentary', '12. Basis of preparation']);
    expect(d.title).toMatch(/Demo Foods/);
    expect(d.subtitle).toMatch(/DRAFT.*2026-11-19.*A\. Analyst.*2025/);
  });

  it('takes the financial summary straight from the data and the engine', () => {
    const t = tables(d).find((x) => x.rows[0]?.[0] === 'Revenue')!;
    expect(t.head).toEqual(['', '2022', '2023', '2024', '2025']);
    expect(t.rows[0].slice(1)).toEqual(['2022', '2023', '2024', '2025'].map((y) => fmtMoney(c.data[y].revenue)));
    const ebitda = t.rows.find((r) => r[0] === 'EBITDA margin')!;
    expect(ebitda[4]).toBe(fmtMetric('pct', a.metrics.ebitda_margin[3]));
    const dscr = t.rows.find((r) => r[0] === 'DSCR (EBITDA basis)')!;
    expect(dscr[4]).toBe(fmtMetric('x', a.metrics.dscr[3]));
  });

  it('shows the same grade, PD and covenant room as the Credit tab', () => {
    const v = runCredit(c, a).values;
    const rating = tables(d).find((x) => x.rows.some((r) => r[0] === 'Final internal grade'))!;
    expect(rating.rows.find((r) => r[0] === 'Final internal grade')![1]).toBe(fmtCalc('grade', v.grade));
    expect(rating.rows.find((r) => r[0] === '12-month probability of default')![1]).toBe(fmtCalc('pct2', v.pd12));
    const cap = tables(d).find((x) => x.head[0] === 'Measure' && x.head[2] === 'With the new facility')!;
    expect(cap.rows[2][2]).toBe(fmtCalc('x', v.pf_dscr));
    expect(cap.rows[2][4]).toBe(fmtCalc('pct', v.cov_dscr_room));
  });

  it('shows the three scenarios exactly as the Scenarios tab runs them', () => {
    const runs = runScenarios(c, a, {}, {});
    const t = tables(d).find((x) => x.head.join() === 'Measure,Base,Downside,Upside')!;
    expect(t.rows).toHaveLength(SUMMARY.length);
    const grade = SUMMARY.findIndex((r) => r.key === 'grade');
    expect(t.rows[grade][2]).toBe(fmtCalc(SUMMARY[grade].fmt, summaryValue(SUMMARY[grade], runs[1])));
    expect(t.rows[0][0]).toBe('Revenue');
  });

  it('lists only the latest year red flags and counts the rest', () => {
    const latest = a.flags.filter((f) => f.year === 2025);
    const t = tables(d).find((x) => x.head.join() === 'Severity,Flag,Value')!;
    expect(t.rows.map((r) => r[1]).sort()).toEqual(latest.map((f) => f.label).sort());
    expect(t.rows[0][0]).toBe('High');
    expect(t.note).toContain(`${a.flags.length - latest.length} further flag`);
  });

  it('copies the analyst notes unchanged and marks empty ones to be completed', () => {
    const s = flat(d);
    expect(s).toContain('Working capital for imports.');
    expect(s).toContain('Approve subject to conditions.');
    expect(s).toContain('[To be completed by the analyst.]');
    const blank = memoOf(demo({ memo: undefined }));
    expect((flat(blank).match(/To be completed by the analyst/g) ?? []).length).toBe(5); // one placeholder per empty note: purpose, strengths, risks, conditions, recommendation
  });

  it('says plainly what is missing', () => {
    const gaps = (blocks: Block[]) => blocks.filter((b): b is Extract<Block, { kind: 'bullets' }> => b.kind === 'bullets').flatMap((b) => b.items).join(' | ');
    const g = gaps(d.blocks);
    expect(g).toMatch(/4 of the 8 qualitative factors have not been scored/);
    expect(g).toMatch(/shareholders' funds have not been entered/);
    expect(g).toMatch(/illustrative analyst assumptions/);
    const noFacility = gaps(memoOf(demo({ credit: undefined })).blocks);
    expect(noFacility).toMatch(/No facility limit has been entered/);
    const qual = tables(d).find((x) => x.head.join() === 'Factor,Analyst score')!;
    expect(qual.rows[0][1]).toBe('3.00');
    expect(qual.rows[4][1]).toMatch(/^Not scored \(3\.00 used\)$/);
  });

  it('keeps figures read from a PDF out until they are accepted, and says they are waiting', () => {
    const pending = setBatch(demo(), parseExtraction({ unit: 'millions', periods: [{ year: 2025, values: [{ key: 'revenue', value: 123456789 }] }] }, { fileName: 'x.pdf', model: 'm', companyUnit: 'millions' }));
    const s = flat(memoOf(pending));
    expect(s).not.toContain('123,456,789');
    expect(s).toMatch(/1 figures read from a PDF are still waiting/);
  });

  it('shows the macro indicators that have a value, with their source', () => {
    const withMacro = memoOf(demo(), { mpr: { manual: { value: 0.27, asOf: '2026-11-01', source: 'CBN MPC communique' } } });
    const t = tables(withMacro).find((x) => x.head[0] === 'Indicator')!;
    expect(t.rows).toEqual([['Monetary Policy Rate (MPR)', '27%', '2026-11-01', 'CBN MPC communique']]);
    expect(flat(d)).toContain('No macro indicators have been entered');
  });

  it('is one short paragraph when no figures have been entered', () => {
    const e = memoOf(emptyCompany('Nothing yet'));
    expect(e.blocks).toHaveLength(1);
    expect(e.title).toMatch(/Nothing yet/);
  });

  it('builds into a valid .docx from a real memo', () => {
    const parts = unzip(buildDocx(d, 'BankerLens draft'));
    const xml = dec.decode(parts['word/document.xml']);
    expect(balanced(xml)).toBe(true);
    expect(xml).toContain('Credit memorandum: Demo Foods Plc');
    expect(xml).toContain('Working capital for imports.');
  });
});

describe('memo notes storage', () => {
  it('keeps notes, caps their length, and drops an all-empty set', () => {
    const s = sanitizeMemoNotes({ preparedBy: 'A', purpose: 'x'.repeat(MAX_NOTE + 50), strengths: 5, extra: 'no' });
    expect(s!.preparedBy).toBe('A');
    expect(s!.purpose).toHaveLength(MAX_NOTE);
    expect(s!.strengths).toBe('');
    expect('extra' in s!).toBe(false);
    expect(sanitizeMemoNotes({ purpose: '   ' })).toBeUndefined();
    expect(sanitizeMemoNotes(null)).toBeUndefined();
    expect(sanitizeMemoNotes([])).toBeUndefined();
  });

  it('survives the company round trip through backups', () => {
    const c = demo();
    expect(normalizeCompany(JSON.parse(JSON.stringify(c))).memo).toEqual(c.memo);
  });
});

describe('memos warn when the latest year has no income statement (found on real data)', () => {
  const partialCompany = () => {
    const c = sampleCompany();
    const last = String(c.years[c.years.length - 1]);
    const d = { ...c.data[last] };
    delete d.revenue;
    return { ...c, data: { ...c.data, [last]: d } };
  };
  const readFirst = (doc: { blocks: { kind: string; items?: string[] }[] }) => doc.blocks.filter((b) => b.kind === 'bullets').flatMap((b) => b.items ?? []).join(' | ');

  it('names the year in the credit memo and the investment memo', () => {
    const c = partialCompany();
    const year = c.years[c.years.length - 1];
    const credit = readFirst(buildCreditMemo({ company: c, analysis: analyze(c), today: '2026-11-27' }) as never);
    const inv = readFirst(buildInvestmentMemo({ company: c, analysis: analyze(c), today: '2026-11-27' }) as never);
    expect(credit).toContain(`The latest year with figures (${year}) has no revenue entered`);
    expect(credit).toContain(`use ${c.years[c.years.length - 2]}, the latest year with an income statement`);
    expect(inv).toContain(`The latest year with figures (${year}) has no revenue entered`);
  });
  it('is silent for a complete latest year and for an empty one', () => {
    const c = sampleCompany();
    expect(readFirst(buildCreditMemo({ company: c, analysis: analyze(c), today: '2026-11-27' }) as never)).not.toMatch(/has no revenue entered/);
    const last = String(c.years[c.years.length - 1]);
    const empty = { ...c, data: { ...c.data, [last]: {} } };
    expect(readFirst(buildCreditMemo({ company: empty, analysis: analyze(empty), today: '2026-11-27' }) as never)).not.toMatch(/has no revenue entered/);
  });
});
