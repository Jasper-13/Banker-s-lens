import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { sampleCompany } from '../src/engine/sample';
import { buildCreditMemo } from '../src/memo/build';
import { CHART_H, CHART_W, chartDescription, chartTable, layoutChart, niceTicks, valueLabel, type ChartSpec, type Prim } from '../src/memo/chart';
import { drawPrims } from '../src/memo/chartpng';
import { buildDocx } from '../src/memo/docx';
import { buildInvestmentMemo } from '../src/memo/investment';
import { financialChartBlocks } from '../src/memo/shared';
import type { Block } from '../src/memo/types';

const dec = new TextDecoder();
const near = (a: number, b: number, d = 6) => expect(Math.abs(a - b)).toBeLessThan(Math.pow(10, -d));
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);

function unzip(bytes: Uint8Array): Record<string, Uint8Array> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out: Record<string, Uint8Array> = {};
  for (let i = 0; i < n; i++) {
    const size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
    const lnl = dv.getUint16(off + 26, true), lel = dv.getUint16(off + 28, true);
    out[name] = bytes.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + size);
    p += 46 + nl + el + cl;
  }
  return out;
}
const text = (f: Uint8Array) => dec.decode(f);
const rects = (P: Prim[]) => P.filter((p): p is Extract<Prim, { t: 'rect' }> => p.t === 'rect');
const texts = (P: Prim[]) => P.filter((p): p is Extract<Prim, { t: 'text' }> => p.t === 'text').map((p) => p.text);

describe('nice ticks', () => {
  it('rounds to 1, 2 or 5 times a power of ten and covers the data', () => {
    expect(niceTicks(0, 100)).toEqual({ ticks: [0, 20, 40, 60, 80, 100], step: 20 });
    expect(niceTicks(0, 97).ticks).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(-30, 120).ticks[0]).toBeLessThanOrEqual(-30);
    // 0.12 to 0.31: rough step 0.0475, nearest nice step 0.05
    expect(niceTicks(0.12, 0.31)).toEqual({ ticks: [0.1, 0.15, 0.2, 0.25, 0.3, 0.35], step: 0.05 });
  });
  it('steps are evenly spaced with no float noise', () => {
    const { ticks, step } = niceTicks(0.01, 0.31);
    for (let i = 1; i < ticks.length; i++) near(ticks[i] - ticks[i - 1], step, 9);
    expect(ticks.every((t) => Number.isFinite(t) && String(t).length < 12)).toBe(true);
  });
  it('a flat series and a lone zero still give a range', () => {
    const a = niceTicks(5, 5);
    expect(a.ticks[0]).toBeLessThan(5);
    expect(a.ticks[a.ticks.length - 1]).toBeGreaterThan(5);
    const z = niceTicks(0, 0);
    expect(z.ticks.length).toBeGreaterThan(1);
  });
  it('never returns a negative zero', () => {
    expect(niceTicks(-100, 100).ticks.some((t) => Object.is(t, -0))).toBe(false);
  });
});

describe('labels', () => {
  it('formats money, percent and times', () => {
    expect(valueLabel(1234567, 'money')).toBe('1,234,567');
    expect(valueLabel(45.678, 'money')).toBe('45.7');
    expect(valueLabel(4.567, 'money')).toBe('4.57');
    expect(valueLabel(0.1234, 'pct')).toBe('12.3%');
    expect(valueLabel(-0.05, 'pct')).toBe('-5.0%');
    expect(valueLabel(2.345, 'x')).toBe('2.3x');
  });
});

describe('bar layout', () => {
  const spec: ChartSpec = { type: 'bars', title: 'T', categories: ['2023', '2024', '2025'], fmt: 'money', series: [{ name: 'A', values: [100, 200, 50] }] };
  it('bar heights are in proportion to the values', () => {
    const P = layoutChart(spec);
    const bars = rects(P).filter((r) => r.fill === '#1F3A5F' && r.w > 12 && r.h > 0 && r.y > 0);
    expect(bars).toHaveLength(3);
    near(bars[1].h / bars[0].h, 2, 6);
    near(bars[0].h / bars[2].h, 2, 6);
    // all bars stand on the same baseline
    for (const b of bars) near(b.y + b.h, bars[0].y + bars[0].h, 6);
  });
  it('a negative bar hangs below the zero line', () => {
    const P = layoutChart({ ...spec, series: [{ name: 'A', values: [100, -50, 20] }] });
    const bars = rects(P).filter((r) => r.fill === '#1F3A5F' && r.w > 12 && r.h > 0 && r.y > 0);
    const base = bars[0].y + bars[0].h;
    near(bars[1].y, base, 6);
    near(bars[1].h * 2, bars[0].h, 6);
  });
  it('a missing figure leaves a gap, not a bar', () => {
    const P = layoutChart({ ...spec, series: [{ name: 'A', values: [100, null, 50] }] });
    expect(rects(P).filter((r) => r.fill === '#1F3A5F' && r.w > 12 && r.y > 0)).toHaveLength(2);
  });
  it('writes the value on each bar and the year under it', () => {
    const t = texts(layoutChart(spec));
    for (const x of ['100', '200', '50', '2023', '2024', '2025', 'T', 'A']) expect(t).toContain(x);
  });
  it('everything stays inside the picture', () => {
    for (const p of layoutChart(spec)) {
      if (p.t === 'rect' && p.x === 0 && p.y === 0) continue;
      const xs = p.t === 'line' ? [p.x1, p.x2] : p.t === 'poly' ? p.pts.map((q) => q[0]) : [p.x, ...(p.t === 'rect' ? [p.x + p.w] : [])];
      const ys = p.t === 'line' ? [p.y1, p.y2] : p.t === 'poly' ? p.pts.map((q) => q[1]) : [p.y, ...(p.t === 'rect' ? [p.y + p.h] : [])];
      for (const x of xs) expect(x >= 0 && x <= CHART_W).toBe(true);
      for (const y of ys) expect(y >= 0 && y <= CHART_H).toBe(true);
    }
  });
  it('two series sit side by side in the same year', () => {
    const P = layoutChart({ ...spec, series: [{ name: 'A', values: [100, 200, 50] }, { name: 'B', values: [80, 120, 60] }] });
    const a = rects(P).filter((r) => r.fill === '#1F3A5F' && r.w > 12 && r.y > 0);
    const b = rects(P).filter((r) => r.fill === '#C46A1B' && r.w > 12 && r.y > 0);
    expect(a).toHaveLength(3);
    expect(b).toHaveLength(3);
    expect(b[0].x).toBeGreaterThan(a[0].x + a[0].w - 1.5);
  });
  it('has nothing to draw with no figures', () => {
    expect(layoutChart({ ...spec, series: [{ name: 'A', values: [null, null, null] }] })).toEqual([]);
    expect(layoutChart({ ...spec, categories: [] })).toEqual([]);
  });
});

describe('line layout', () => {
  const spec: ChartSpec = { type: 'lines', title: 'M', categories: ['a', 'b', 'c', 'd'], fmt: 'pct', series: [{ name: 'X', values: [0.1, 0.2, 0.15, 0.3] }] };
  it('draws one connected line through every point, higher values higher up', () => {
    const P = layoutChart(spec);
    const lines = P.filter((p): p is Extract<Prim, { t: 'poly' }> => p.t === 'poly');
    expect(lines).toHaveLength(1);
    const pts = lines[0].pts;
    expect(pts).toHaveLength(4);
    expect(pts[1][1]).toBeLessThan(pts[0][1]);
    expect(pts[3][1]).toBeLessThan(pts[1][1]);
    expect(pts[2][1]).toBeGreaterThan(pts[1][1]);
    expect(P.filter((p) => p.t === 'dot')).toHaveLength(4);
  });
  it('splits the line at a gap in the data', () => {
    const P = layoutChart({ ...spec, series: [{ name: 'X', values: [0.1, 0.2, null, 0.3, 0.35] }], categories: ['a', 'b', 'c', 'd', 'e'] });
    const lines = P.filter((p): p is Extract<Prim, { t: 'poly' }> => p.t === 'poly');
    expect(lines.map((l) => l.pts.length)).toEqual([2, 2]);
  });
  it('a lone point is a dot with no line', () => {
    const P = layoutChart({ ...spec, series: [{ name: 'X', values: [null, 0.2, null, null] }] });
    expect(P.filter((p) => p.t === 'poly')).toHaveLength(0);
    expect(P.filter((p) => p.t === 'dot')).toHaveLength(1);
  });
  it('percent axis labels', () => {
    const t = texts(layoutChart(spec));
    expect(t.some((x) => /^\d+%$/.test(x))).toBe(true);
  });
  it('wraps a long legend instead of running off the page', () => {
    const many: ChartSpec = { ...spec, series: [0, 1, 2, 3, 4].map((i) => ({ name: `Terminal growth ${i}.0%`, values: [0.1, 0.2, 0.3, 0.4] })) };
    const P = layoutChart(many);
    const keys = rects(P).filter((r) => r.w === 10 && r.h === 10);
    expect(keys).toHaveLength(5);
    expect(new Set(keys.map((k) => k.y)).size).toBeGreaterThan(1);
    for (const k of keys) expect(k.x + 14 + 100).toBeLessThan(CHART_W + 60);
  });
});

describe('descriptions and fallback tables', () => {
  const spec: ChartSpec = { type: 'bars', title: 'Revenue (NGN million)', categories: ['2024', '2025'], fmt: 'money', series: [{ name: 'Revenue', values: [1200, null] }] };
  it('describes the figures in words', () => {
    expect(chartDescription(spec)).toBe('Revenue (NGN million). Revenue: 2024 1,200, 2025 not meaningful.');
  });
  it('the table carries the same figures', () => {
    const t = chartTable(spec);
    expect(t.head).toEqual(['', '2024', '2025']);
    expect(t.rows).toEqual([['Revenue', '1,200', 'n.m.']]);
  });
});

describe('canvas painter', () => {
  it('maps every primitive to a canvas call', () => {
    const calls: string[] = [];
    const rec = new Proxy({}, { get: (_t, k) => (k === 'canvas' ? {} : (..._a: unknown[]) => calls.push(String(k))), set: (_t, k) => (calls.push(`set:${String(k)}`), true) });
    const P = layoutChart({ type: 'lines', title: 'M', categories: ['a', 'b'], fmt: 'pct', series: [{ name: 'X', values: [0.1, 0.2] }] });
    drawPrims(rec as unknown as CanvasRenderingContext2D, P);
    for (const k of ['fillRect', 'moveTo', 'lineTo', 'stroke', 'arc', 'fill', 'fillText']) expect(calls).toContain(k);
    expect(calls.filter((c) => c === 'fillText')).toHaveLength(texts(P).length);
  });
});

describe('charts in the memos', () => {
  it('the financial charts use the Analysis tab figures for the last years with data', () => {
    const c = sampleCompany();
    const a = analyze(c);
    const charts = financialChartBlocks(c, a).filter((b): b is Extract<Block, { kind: 'chart' }> => b.kind === 'chart');
    expect(charts.map((b) => b.spec.title)).toEqual([`Revenue and EBITDA (${c.currency} ${c.unit})`, 'EBITDA margin and net margin', 'Net debt to EBITDA (times; below zero means net cash)']);
    const idx = a.hasData.map((h, i) => (h ? i : -1)).filter((i) => i >= 0).slice(-6);
    expect(charts[0].spec.categories).toEqual(idx.map((i) => String(a.years[i])));
    expect(charts[0].spec.series[0].values).toEqual(idx.map((i) => c.data[String(a.years[i])].revenue));
    expect(charts[0].spec.series[1].values).toEqual(idx.map((i) => a.metrics.ebitda[i]));
    expect(charts[1].spec.series[0].values).toEqual(idx.map((i) => a.metrics.ebitda_margin[i]));
    expect(charts[2].spec.series[0].values).toEqual(idx.map((i) => a.metrics.net_debt_to_ebitda[i]));
  });
  it('no charts with fewer than two years of data', () => {
    const c = sampleCompany();
    const one = { ...c, data: { [String(c.years[c.years.length - 1])]: c.data[String(c.years[c.years.length - 1])] } };
    expect(financialChartBlocks(one, analyze(one))).toEqual([]);
  });
  it('both memos carry them, after the financial summary', () => {
    const c = sampleCompany();
    const credit = buildCreditMemo({ company: c, analysis: analyze(c), today: '2026-11-25', macro: {} });
    const i = credit.blocks.findIndex((b) => b.kind === 'heading' && b.text === '2. Financial summary');
    expect(credit.blocks[i + 1].kind).toBe('table');
    expect(credit.blocks[i + 2].kind).toBe('chart');
    const inv = buildInvestmentMemo({ company: c, analysis: analyze(c), today: '2026-11-25', macro: {}, companies: [c] });
    expect(inv.blocks.filter((b) => b.kind === 'chart').length).toBe(4);
  });
  it('the sensitivity chart repeats the grid figures exactly', () => {
    const c = sampleCompany();
    const inv = buildInvestmentMemo({ company: c, analysis: analyze(c), today: '2026-11-25', macro: {}, companies: [c] });
    const chart = inv.blocks.filter((b): b is Extract<Block, { kind: 'chart' }> => b.kind === 'chart').find((b) => b.spec.title.startsWith('Equity value by discount rate'))!;
    const grid = inv.blocks.find((b): b is Extract<Block, { kind: 'table' }> => b.kind === 'table' && b.head[0] === 'Discount rate / terminal growth')!;
    expect(chart.spec.categories).toEqual(grid.rows.map((r) => r[0]));
    expect(chart.spec.series).toHaveLength(5);
    expect(chart.spec.series.map((s) => s.name)).toEqual(grid.head.slice(1).map((h) => `Terminal growth ${h}`));
    // the chart's value labels, formatted for the table, match the table's own cells
    chart.spec.series.forEach((s, col) => s.values.forEach((v, row) => {
      const cell = grid.rows[row][col + 1];
      if (v === null) expect(cell).toBe('n.m.');
      else expect(Math.round(v)).toBe(Number(cell.replace(/,/g, '')));
    }));
  });
  it('the charts add no dash as punctuation', () => {
    const c = sampleCompany();
    const inv = buildInvestmentMemo({ company: c, analysis: analyze(c), today: '2026-11-25', macro: {}, companies: [c] });
    for (const b of inv.blocks) if (b.kind === 'chart') expect(chartDescription(b.spec) + b.spec.title).not.toMatch(/[\u2013\u2014]/);
  });
});

describe('charts in Word', () => {
  const c = sampleCompany();
  const doc = buildCreditMemo({ company: c, analysis: analyze(c), today: '2026-11-25', macro: {} });
  const chartIdx = doc.blocks.map((b, i) => (b.kind === 'chart' ? i : -1)).filter((i) => i >= 0);
  const when = new Date('2026-11-25T10:00:00Z');

  it('embeds each picture inline with its description, a relationship and a content type', () => {
    const images = Object.fromEntries(chartIdx.map((i) => [i, { png: PNG }]));
    const z = unzip(buildDocx(doc, 'x', when, images));
    const xml = text(z['word/document.xml']);
    expect(xml.match(/<w:drawing>/g)).toHaveLength(3);
    expect(xml.match(/<wp:inline /g)).toHaveLength(3);
    expect(xml).toContain('xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"');
    for (const n of [1, 2, 3]) {
      expect(z[`word/media/chart${n}.png`]).toEqual(PNG);
      expect(text(z['word/_rels/document.xml.rels'])).toContain(`Id="rId${10 + n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/chart${n}.png"`);
      expect(xml).toContain(`r:embed="rId${10 + n}"`);
      expect(xml).toContain(`<wp:docPr id="${n}" name="Chart ${n}" descr="`);
    }
    expect(text(z['[Content_Types].xml'])).toContain('<Default Extension="png" ContentType="image/png"/>');
    expect(xml).toContain('Revenue and EBITDA');
    // the aspect ratio of the picture is that of the chart
    const m = xml.match(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/)!;
    near(Number(m[2]) / Number(m[1]), CHART_H / CHART_W, 4);
    expect(Number(m[1])).toBeLessThanOrEqual((11906 - 2000) * 635);
  });
  it('gives the same figures as a table when there is no picture', () => {
    const z = unzip(buildDocx(doc, 'x', when));
    const xml = text(z['word/document.xml']);
    expect(xml).not.toContain('<w:drawing>');
    expect(Object.keys(z).some((k) => k.startsWith('word/media/'))).toBe(false);
    expect(text(z['[Content_Types].xml'])).not.toContain('png');
    expect(xml).toContain('Net debt to EBITDA (times; below zero means net cash)');
    expect(xml).toContain('EBITDA margin and net margin');
  });
  it('refuses bytes that are not a PNG and uses the table instead', () => {
    const z = unzip(buildDocx(doc, 'x', when, { [chartIdx[0]]: { png: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) } }));
    expect(text(z['word/document.xml'])).not.toContain('<w:drawing>');
    expect(Object.keys(z).some((k) => k.startsWith('word/media/'))).toBe(false);
  });
  it('a mix of pictures and tables numbers the pictures from 1', () => {
    const z = unzip(buildDocx(doc, 'x', when, { [chartIdx[1]]: { png: PNG } }));
    expect(Object.keys(z).filter((k) => k.startsWith('word/media/'))).toEqual(['word/media/chart1.png']);
    expect(text(z['word/document.xml'])).toContain('r:embed="rId11"');
  });
  it('escapes the description so the XML stays well formed', () => {
    const evil: ChartSpec = { type: 'bars', title: 'A "quoted" <title> & more', categories: ['a'], fmt: 'money', series: [{ name: 'S<1>', values: [1] }] };
    const z = unzip(buildDocx({ title: 't', subtitle: 's', blocks: [{ kind: 'chart', spec: evil }] }, 'x', when, { 0: { png: PNG } }));
    const xml = text(z['word/document.xml']);
    expect(xml).toContain('descr="A &quot;quoted&quot; &lt;title&gt; &amp; more.');
    expect(xml).not.toMatch(/descr="[^"]*[<>][^"]*"/);
  });
});
