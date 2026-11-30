import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { emptyCompany } from '../src/engine/company';
import { sampleCompany } from '../src/engine/sample';
import type { Company } from '../src/engine/types';
import { normalizeCompany } from '../src/io/backup';
import { diffSnapshots, MAX_CHANGES, recordVersion, sanitizeMemoLog, snapshotInputs, type MemoLog } from '../src/memo/changelog';
import { buildCreditMemo } from '../src/memo/build';
import { buildDocx } from '../src/memo/docx';
import { buildInvestmentMemo } from '../src/memo/investment';
import { MAX_NOTE, sanitizeMemoNotes } from '../src/memo/sanitize';
import type { Block, MemoDoc } from '../src/memo/types';

const TODAY = '2026-11-25';
const dec = new TextDecoder();
const fmt = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 2 });
const lastYear = (c: Company) => c.years[c.years.length - 1];
const credit = (c: Company) => buildCreditMemo({ company: c, analysis: analyze(c), today: TODAY, macro: {} });
const invest = (c: Company) => buildInvestmentMemo({ company: c, analysis: analyze(c), today: TODAY, macro: {}, companies: [c] });
const cover = (d: MemoDoc) => d.blocks.slice(0, d.blocks.findIndex((b) => b.kind === 'pagebreak') + 1);
const tables = (bs: Block[]) => bs.filter((b): b is Extract<Block, { kind: 'table' }> => b.kind === 'table');
const withRevenue = (c: Company, rev: number): Company => ({ ...c, data: { ...c.data, [String(lastYear(c))]: { ...c.data[String(lastYear(c))], revenue: rev } } });

describe('snapshot and diff', () => {
  it('records only entered figures, with section labels', () => {
    const c = sampleCompany();
    const s = snapshotInputs(c);
    const rev = c.data[String(lastYear(c))].revenue;
    expect(s[`Financials: Revenue ${lastYear(c)}`]).toBe(fmt(rev));
    expect(s['Company: name']).toBe(c.name);
    expect(s['Valuation: Share price']).toBe('14');
    expect(s['Valuation: Terminal growth rate']).toMatch(/^7%$/);
    expect(Object.keys(s).every((k) => /^(Company|Financials|Credit|Valuation|Appraisal): /.test(k))).toBe(true);
    expect(Object.values(s).every((v) => v.trim() !== '')).toBe(true);
  });
  it('an empty company has almost nothing', () => {
    const s = snapshotInputs({ ...emptyCompany('x'), name: '', sector: '' });
    expect(Object.keys(s).length).toBeLessThan(4);
  });
  it('words entered, changed and cleared figures', () => {
    expect(diffSnapshots({ A: '1', B: '2', C: '3' }, { A: '1', B: '5', D: '7' })).toEqual(['B changed from 2 to 5', 'D entered: 7', 'C cleared (was 3)']);
    expect(diffSnapshots({ A: '1' }, { A: '1' })).toEqual([]);
  });
  it('the appraisal inputs and cash flows are part of the snapshot', () => {
    const c: Company = { ...sampleCompany(), appraisal: { v: { b_rate: 0.2, e_price: 1500 }, flows: { '0': -1500, '2': 900 }, text: { b_source: 'CBN' } } };
    const s = snapshotInputs(c);
    expect(s['Appraisal: Treasury bill rate, typed in']).toBe('20%');
    expect(s['Appraisal: Price paid for the shares']).toBe('1,500');
    expect(s['Appraisal: cash flow, year 0']).toBe('-1,500');
    expect(s['Appraisal: Source of the typed Treasury bill rate']).toBe('CBN');
  });
});

describe('recording versions', () => {
  it('the first version is the starting point and lists nothing', () => {
    const c = sampleCompany();
    const log = recordVersion(undefined, c, { version: ' 1.0 draft ', date: TODAY, by: 'A. Analyst', note: 'First pass' });
    expect(log.entries).toHaveLength(1);
    expect(log.entries[0]).toEqual({ version: '1.0 draft', date: TODAY, by: 'A. Analyst', note: 'First pass', changes: [], count: 0, start: true });
    expect(log.base).toEqual(snapshotInputs(c));
  });
  it('the next version lists exactly what changed', () => {
    const c = sampleCompany();
    const v1 = recordVersion(undefined, c, { version: '1.0', date: '2026-11-20', by: 'A', note: '' });
    const rev = c.data[String(lastYear(c))].revenue;
    const c2: Company = { ...withRevenue(c, rev + 500), valuation: { ...c.valuation!, v: { ...c.valuation!.v, price: 16 } } };
    const v2 = recordVersion(v1, c2, { version: '1.1', date: TODAY, by: 'A', note: 'Updated price and revenue' });
    const e = v2.entries[1];
    expect(e.start).toBeUndefined();
    expect(e.count).toBe(2);
    expect(e.changes).toContain(`Financials: Revenue ${lastYear(c)} changed from ${fmt(rev)} to ${fmt(rev + 500)}`);
    expect(e.changes).toContain('Valuation: Share price changed from 14 to 16');
    expect(v2.base).toEqual(snapshotInputs(c2));
    expect(v2.entries[0]).toEqual(v1.entries[0]);
  });
  it('recording again with nothing changed lists zero changes', () => {
    const c = sampleCompany();
    const v1 = recordVersion(undefined, c, { version: '1.0', date: '2026-11-20', by: '', note: '' });
    const v2 = recordVersion(v1, c, { version: '1.0', date: TODAY, by: '', note: '' });
    expect(v2.entries[1].count).toBe(0);
    expect(v2.entries[1].changes).toEqual([]);
    expect(v2.entries[1].start).toBeUndefined();
  });
  it('keeps at most MAX_CHANGES lines but counts them all', () => {
    // Sixteen years of the sample's latest figures: far more entered figures than the cap.
    const s = sampleCompany();
    const row = s.data[String(lastYear(s))];
    const years = Array.from({ length: 16 }, (_, i) => 2010 + i);
    const big: Company = { ...s, years, data: Object.fromEntries(years.map((y) => [String(y), { ...row }])) };
    const v1 = recordVersion(undefined, big, { version: '1', date: '2026-11-20', by: '', note: '' });
    const bumped: Record<string, Record<string, number>> = {};
    for (const [y, r] of Object.entries(big.data)) bumped[y] = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v + 1]));
    const v2 = recordVersion(v1, { ...big, data: bumped }, { version: '2', date: TODAY, by: '', note: '' });
    expect(v2.entries[1].count).toBe(16 * Object.keys(row).length);
    expect(v2.entries[1].count).toBeGreaterThan(MAX_CHANGES);
    expect(v2.entries[1].changes).toHaveLength(MAX_CHANGES);
  });
  it('clipping long text', () => {
    const log = recordVersion(undefined, sampleCompany(), { version: 'v'.repeat(200), date: TODAY, by: 'b'.repeat(300), note: 'n'.repeat(900) });
    expect(log.entries[0].version).toHaveLength(60);
    expect(log.entries[0].by).toHaveLength(120);
    expect(log.entries[0].note).toHaveLength(300);
  });
});

describe('reading a stored log', () => {
  const good: MemoLog = { base: { 'Company: name': 'X' }, entries: [{ version: '1', date: '2026-11-20', by: 'A', note: '', changes: [], count: 0, start: true }] };
  it('keeps a good log', () => {
    expect(sanitizeMemoLog(JSON.parse(JSON.stringify(good)))).toEqual(good);
  });
  it('drops rubbish', () => {
    expect(sanitizeMemoLog(null)).toBeUndefined();
    expect(sanitizeMemoLog([])).toBeUndefined();
    expect(sanitizeMemoLog('x')).toBeUndefined();
    expect(sanitizeMemoLog({ base: {}, entries: [] })).toBeUndefined();
    expect(sanitizeMemoLog({ base: {}, entries: [{ date: 'yesterday' }] })).toBeUndefined();
    expect(sanitizeMemoLog({ base: { a: 5, b: 'ok' }, entries: [{ version: 1, date: '2026-11-20' }] })).toEqual({ base: { b: 'ok' }, entries: [{ version: '', date: '2026-11-20', by: '', note: '', changes: [], count: 0 }] });
  });
  it('repairs a count smaller than the lines kept', () => {
    const r = sanitizeMemoLog({ base: {}, entries: [{ date: '2026-11-20', changes: ['a', 'b', 'c'], count: 1 }] });
    expect(r?.entries[0].count).toBe(3);
  });
  it('survives a backup round trip', () => {
    const c: Company = { ...sampleCompany(), memoLog: good };
    const back = normalizeCompany(JSON.parse(JSON.stringify(c)));
    expect(back?.memoLog).toEqual(good);
  });
  it('memo notes keep the new cover fields and clip them', () => {
    const n = sanitizeMemoNotes({ preparedBy: 'A', reviewedBy: 'B', approvedBy: 'C', version: '1.0', purpose: 'p' });
    expect(n).toMatchObject({ reviewedBy: 'B', approvedBy: 'C', version: '1.0' });
    expect(sanitizeMemoNotes({ version: 'x'.repeat(MAX_NOTE + 50) })?.version).toHaveLength(MAX_NOTE);
    expect(sanitizeMemoNotes({ reviewedBy: '   ' })).toBeUndefined();
  });
});

describe('cover page', () => {
  it('comes first, before section 1, and ends with a page break', () => {
    const d = credit(sampleCompany());
    const c = cover(d);
    expect(c[c.length - 1].kind).toBe('pagebreak');
    expect(d.blocks.filter((b) => b.kind === 'pagebreak')).toHaveLength(1);
    const next = d.blocks[c.length];
    expect(next.kind === 'heading' && next.text).toBe('1. Request and recommendation');
    expect(c.filter((b) => b.kind === 'heading' && b.level === 1)).toHaveLength(0);
  });
  it('has document control and sign-off with the names typed', () => {
    const c: Company = { ...sampleCompany(), memo: { ...sampleCompany().memo!, preparedBy: 'A. Analyst', reviewedBy: 'R. Reviewer', approvedBy: 'C. Committee', version: '1.2 draft', purpose: '', strengths: '', risks: '', conditions: '', recommendation: '', thesis: '', valuationView: '', invRisks: '', invRecommendation: '' } };
    const t = tables(cover(credit(c)));
    const ctl = t[0].rows;
    expect(ctl.find((r) => r[0] === 'Document')?.[1]).toBe('Credit memorandum');
    expect(ctl.find((r) => r[0] === 'Version')?.[1]).toBe('1.2 draft');
    expect(ctl.find((r) => r[0] === 'Date prepared')?.[1]).toBe(TODAY);
    expect(ctl.find((r) => r[0] === 'Financial year')?.[1]).toBe(String(lastYear(c)));
    expect(t[1].head).toEqual(['Role', 'Name', 'Signature', 'Date']);
    expect(t[1].rows.map((r) => [r[0], r[1]])).toEqual([['Prepared by', 'A. Analyst'], ['Reviewed by', 'R. Reviewer'], ['Approved by', 'C. Committee']]);
  });
  it('shows Not entered for a missing version and leaves sign-off names blank to write in', () => {
    const t = tables(cover(credit(sampleCompany())));
    expect(t[0].rows.find((r) => r[0] === 'Version')?.[1]).toBe('Not entered');
    expect(t[1].rows.every((r) => r[1] === '' || r[0] === 'Prepared by')).toBe(true);
  });
  it('the investment memo has its own cover', () => {
    const t = tables(cover(invest(sampleCompany())));
    expect(t[0].rows.find((r) => r[0] === 'Document')?.[1]).toBe('Investment memorandum');
    expect(t[0].rows.find((r) => r[0] === 'Company')?.[1]).toBe(sampleCompany().name);
    expect(t[0].rows.find((r) => r[0] === 'Valuation date')?.[1]).toBe(`End of ${lastYear(sampleCompany())}`);
  });
  it('is absent when no figures have been entered', () => {
    const d = credit({ ...emptyCompany('x'), name: 'Empty' });
    expect(d.blocks.some((b) => b.kind === 'pagebreak')).toBe(false);
  });
  it('says no version is recorded when there is no log', () => {
    expect(JSON.stringify(cover(credit(sampleCompany())))).toMatch(/No version has been recorded/);
  });
  it('lists pending changes since the last recorded version', () => {
    const c = sampleCompany();
    const logged: Company = { ...c, memoLog: recordVersion(undefined, c, { version: '1.0', date: '2026-11-20', by: 'A', note: 'Start' }) };
    const same = JSON.stringify(cover(credit(logged)));
    expect(same).toMatch(/No input has changed since version 1\.0 was recorded on 2026-11-20/);
    const rev = c.data[String(lastYear(c))].revenue;
    const edited = withRevenue(logged, rev + 100);
    const cv = cover(credit(edited));
    expect(JSON.stringify(cv)).toMatch(/Inputs changed since version 1\.0 was recorded on 2026-11-20: 1\./);
    const bullets = cv.find((b) => b.kind === 'bullets') as Extract<Block, { kind: 'bullets' }>;
    expect(bullets.items).toEqual([`Financials: Revenue ${lastYear(c)} changed from ${fmt(rev)} to ${fmt(rev + 100)}`]);
  });
  it('caps the pending list and says how many more', () => {
    const c = sampleCompany();
    const logged: Company = { ...c, memoLog: recordVersion(undefined, c, { version: '1', date: '2026-11-20', by: '', note: '' }) };
    const years: Record<string, Record<string, number>> = {};
    for (const [y, row] of Object.entries(c.data)) years[y] = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v + 1]));
    const cv = cover({ ...credit({ ...logged, data: years }) });
    const bullets = cv.find((b) => b.kind === 'bullets') as Extract<Block, { kind: 'bullets' }>;
    expect(bullets.items).toHaveLength(26);
    expect(bullets.items[25]).toMatch(/^and \d+ more$/);
  });
  it('lists recorded versions newest first', () => {
    let log = recordVersion(undefined, sampleCompany(), { version: '1.0', date: '2026-11-18', by: 'A', note: 'Start' });
    const c2 = withRevenue(sampleCompany(), 999);
    log = recordVersion(log, c2, { version: '1.1', date: '2026-11-22', by: 'B', note: 'Revenue corrected' });
    const t = tables(cover(credit({ ...c2, memoLog: log })));
    const versions = t[t.length - 1];
    expect(versions.head).toEqual(['Version', 'Date', 'Recorded by', 'Note', 'Inputs changed']);
    expect(versions.rows).toEqual([['1.1', '2026-11-22', 'B', 'Revenue corrected', '1'], ['1.0', '2026-11-18', 'A', 'Start', 'Starting point']]);
  });
  it('uses no dash as punctuation', () => {
    const c = sampleCompany();
    const logged: Company = withRevenue({ ...c, memoLog: recordVersion(undefined, c, { version: '1', date: '2026-11-20', by: 'A', note: 'n' }) }, 5);
    expect(JSON.stringify(cover(credit(logged)))).not.toMatch(/[\u2013\u2014]/);
    expect(JSON.stringify(cover(invest(logged)))).not.toMatch(/[\u2013\u2014]/);
  });
});

describe('page break in Word', () => {
  function documentXml(bytes: Uint8Array): string {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const eocd = bytes.length - 22;
    const n = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    for (let i = 0; i < n; i++) {
      const size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
      if (name === 'word/document.xml') {
        const lnl = dv.getUint16(off + 26, true), lel = dv.getUint16(off + 28, true);
        return dec.decode(bytes.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + size));
      }
      p += 46 + nl + el + cl;
    }
    throw new Error('no document.xml');
  }
  it('writes exactly one page break, after the cover', () => {
    const xml = documentXml(buildDocx(credit(sampleCompany()), 'x', new Date('2026-11-25T10:00:00Z')));
    expect(xml.match(/<w:br w:type="page"\/>/g)).toHaveLength(1);
    expect(xml.indexOf('Sign-off')).toBeLessThan(xml.indexOf('<w:br w:type="page"/>'));
    expect(xml.indexOf('<w:br w:type="page"/>')).toBeLessThan(xml.indexOf('1. Request and recommendation'));
  });
});
