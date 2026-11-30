import type { Block } from './types';

/**
 * Charts in the memos. A chart is a plain description (ChartSpec) of figures that were already calculated elsewhere.
 * layoutChart turns it into drawing primitives. The screen draws them as SVG and Word gets them as a PNG painted on a canvas,
 * so the two cannot differ. Nothing here works out a figure about a company.
 */
export type ChartFmt = 'money' | 'pct' | 'x';

export interface ChartSeries {
  name: string;
  values: (number | null)[];
}

export interface ChartSpec {
  type: 'bars' | 'lines';
  title: string;
  categories: string[];
  series: ChartSeries[];
  fmt: ChartFmt;
}

export const CHART_W = 720;
export const CHART_H = 260;
export const PALETTE = ['#1F3A5F', '#C46A1B', '#2E8B57', '#8E44AD', '#B03A2E'];

export type Prim =
  | { t: 'rect'; x: number; y: number; w: number; h: number; fill: string }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; stroke: string; width: number }
  | { t: 'poly'; pts: [number, number][]; stroke: string; width: number }
  | { t: 'dot'; x: number; y: number; r: number; fill: string }
  | { t: 'text'; x: number; y: number; text: string; size: number; anchor: 'start' | 'middle' | 'end'; fill: string; bold?: boolean };

const INK = '#1b2430';
const MUTED = '#55606E';
const GRID = '#E3E7EC';
const AXIS = '#8A94A3';

const clean = (x: number, step: number) => (Math.abs(x) < step * 1e-9 ? 0 : x);

/** Round tick values that cover min to max, a 1, 2 or 5 times a power of ten apart. */
export function niceTicks(min: number, max: number, target = 5): { ticks: number[]; step: number } {
  let lo = min;
  let hi = max;
  if (hi === lo) {
    const pad = hi === 0 ? 1 : Math.abs(hi) * 0.1;
    lo -= pad;
    hi += pad;
  }
  const rough = (hi - lo) / (target - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  // The usual nice number rounding: the step is the nearest of 1, 2, 5 or 10 times a power of ten, which keeps the axis from being too sparse.
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const start = Math.floor(lo / step + 1e-9) * step;
  const end = Math.ceil(hi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let i = 0; start + i * step <= end + step * 1e-9; i++) ticks.push(clean(+(start + i * step).toFixed(10), step));
  return { ticks, step };
}

const decimalsFor = (step: number) => (step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step) - 1e-9)));

function tickLabel(v: number, step: number, fmt: ChartFmt): string {
  if (fmt === 'pct') return `${(v * 100).toFixed(decimalsFor(step * 100))}%`;
  if (fmt === 'x') return `${v.toFixed(Math.max(1, decimalsFor(step)))}x`;
  const d = decimalsFor(step);
  return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

/** A figure written on a bar or point, or in the description of the chart. */
export function valueLabel(v: number, fmt: ChartFmt): string {
  if (fmt === 'pct') return `${(v * 100).toFixed(1)}%`;
  if (fmt === 'x') return `${v.toFixed(1)}x`;
  const a = Math.abs(v);
  return v.toLocaleString('en-US', { maximumFractionDigits: a >= 100 ? 0 : a >= 10 ? 1 : 2 });
}

const textW = (s: string, size: number) => s.length * size * 0.56;

export function layoutChart(spec: ChartSpec): Prim[] {
  const all = spec.series.flatMap((s) => s.values).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (all.length === 0 || spec.categories.length === 0) return [];
  const W = CHART_W;
  const H = CHART_H;
  const P: Prim[] = [{ t: 'rect', x: 0, y: 0, w: W, h: H, fill: '#ffffff' }];
  P.push({ t: 'text', x: 16, y: 22, text: spec.title, size: 14, anchor: 'start', fill: INK, bold: true });

  // Legend, wrapped to a new row when it would run off the page.
  let lx = 16;
  let ly = 42;
  spec.series.forEach((s, i) => {
    const w = 14 + textW(s.name, 11) + 18;
    if (lx + w > W - 16 && lx > 16) {
      lx = 16;
      ly += 16;
    }
    P.push({ t: 'rect', x: lx, y: ly - 9, w: 10, h: 10, fill: PALETTE[i % PALETTE.length] });
    P.push({ t: 'text', x: lx + 14, y: ly, text: s.name, size: 11, anchor: 'start', fill: INK });
    lx += w;
  });

  const left = 64;
  const right = W - 16;
  const top = ly + 16;
  const bottom = H - 30;
  const bars = spec.type === 'bars';
  const { ticks, step } = niceTicks(bars ? Math.min(0, ...all) : Math.min(...all), bars ? Math.max(0, ...all) : Math.max(...all));
  const tmin = ticks[0];
  const tmax = ticks[ticks.length - 1];
  const y = (v: number) => bottom - ((v - tmin) / (tmax - tmin)) * (bottom - top);

  for (const t of ticks) {
    P.push({ t: 'line', x1: left, y1: y(t), x2: right, y2: y(t), stroke: t === 0 && tmin < 0 ? AXIS : GRID, width: 1 });
    P.push({ t: 'text', x: left - 8, y: y(t) + 4, text: tickLabel(t, step, spec.fmt), size: 10, anchor: 'end', fill: MUTED });
  }
  P.push({ t: 'line', x1: left, y1: bottom, x2: right, y2: bottom, stroke: AXIS, width: 1 });

  const n = spec.categories.length;
  const ns = spec.series.length;
  const band = (right - left) / n;
  spec.categories.forEach((c, i) => P.push({ t: 'text', x: left + band * (i + 0.5), y: bottom + 18, text: c, size: n > 8 ? 10 : 11, anchor: 'middle', fill: MUTED }));

  if (bars) {
    const groupW = band * 0.72;
    const barW = groupW / ns;
    const labels = n * ns <= 12;
    spec.series.forEach((s, j) => {
      s.values.forEach((v, i) => {
        if (v === null || !Number.isFinite(v)) return;
        const x0 = left + band * (i + 0.5) - groupW / 2 + j * barW;
        const yv = y(v);
        const y0 = y(0);
        P.push({ t: 'rect', x: x0 + 1, y: Math.min(y0, yv), w: Math.max(1, barW - 2), h: Math.abs(y0 - yv), fill: PALETTE[j % PALETTE.length] });
        if (labels) P.push({ t: 'text', x: x0 + barW / 2, y: v >= 0 ? yv - 4 : yv + 12, text: valueLabel(v, spec.fmt), size: 10, anchor: 'middle', fill: INK });
      });
    });
  } else {
    const labels = ns <= 2 && n <= 7;
    spec.series.forEach((s, j) => {
      const colour = PALETTE[j % PALETTE.length];
      let seg: [number, number][] = [];
      const flush = () => {
        if (seg.length >= 2) P.push({ t: 'poly', pts: seg, stroke: colour, width: 2 });
        seg = [];
      };
      // A gap in the data ends the line: the next point starts a new segment.
      s.values.forEach((v, i) => {
        if (v === null || !Number.isFinite(v)) flush();
        else seg.push([left + band * (i + 0.5), y(v)]);
      });
      flush();
      s.values.forEach((v, i) => {
        if (v === null || !Number.isFinite(v)) return;
        const px = left + band * (i + 0.5);
        P.push({ t: 'dot', x: px, y: y(v), r: 3, fill: colour });
        if (labels) P.push({ t: 'text', x: px, y: y(v) - 8, text: valueLabel(v, spec.fmt), size: 10, anchor: 'middle', fill: INK });
      });
    });
  }
  return P;
}

/** The chart in words, for a screen reader and for the picture's alternative text in Word. */
export function chartDescription(spec: ChartSpec): string {
  const parts = spec.series.map((s) => `${s.name}: ${spec.categories.map((c, i) => `${c} ${s.values[i] === null || s.values[i] === undefined ? 'not meaningful' : valueLabel(s.values[i] as number, spec.fmt)}`).join(', ')}`);
  return `${spec.title}. ${parts.join('. ')}.`;
}

/** The same figures as a table, used in Word when no picture could be made. */
export function chartTable(spec: ChartSpec): Extract<Block, { kind: 'table' }> {
  return {
    kind: 'table',
    head: ['', ...spec.categories],
    align: ['l', ...spec.categories.map((): 'r' => 'r')],
    rows: spec.series.map((s) => [s.name, ...spec.categories.map((_, i) => (s.values[i] === null || s.values[i] === undefined ? 'n.m.' : valueLabel(s.values[i] as number, spec.fmt)))]),
  };
}
