import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtMoney, type Analysis, type Company } from '../engine';
import { niceAxis } from './axis';

/**
 * Chart colours come from CSS variables (--s1..--s3) defined in styles.css for light and dark.
 * Each chart uses at most three series in fixed slot order, which is the range the data-viz
 * palette validates for colour-blind safety. A legend is always shown, hover tooltips are on,
 * and the full numbers are in the Analysis table below the charts.
 */

type Row = Record<string, number | string | null>;

const tickMoney = (v: number) => fmtMoney(v);
const tickPct = (v: number) => `${Math.round(v * 100)}%`;
const tickX = (v: number) => `${v.toFixed(1)}x`;
const tipMoney = (v: unknown) => (typeof v === 'number' ? fmtMoney(v) : 'n.m.');
const tipPct = (v: unknown) => (typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : 'n.m.');
const tipX = (v: unknown) => (typeof v === 'number' ? `${v.toFixed(2)}x` : 'n.m.');

const axisProps = { tick: { fontSize: 11 }, tickLine: false, axisLine: { stroke: 'var(--line-strong)' } } as const;
const tooltipStyle = {
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, fontSize: 12, color: 'var(--ink)' },
  labelStyle: { color: 'var(--ink)', fontWeight: 600 },
  cursor: { fill: 'var(--hover)' },
} as const;

/** Marker in the series colour with a surface-coloured ring, so overlapping points stay readable. */
const dotFor = (color: string) => ({ r: 4, fill: color, stroke: 'var(--surface)', strokeWidth: 2 });
const activeDotFor = (color: string) => ({ r: 6, fill: color, stroke: 'var(--surface)', strokeWidth: 2 });

function ChartCard({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <figure className="chart-card">
      <figcaption>
        <strong>{title}</strong>
        {note && <div className="muted small-text">{note}</div>}
      </figcaption>
      <div className="chart-box">{children}</div>
    </figure>
  );
}

export function Charts({ company, analysis }: { company: Company; analysis: Analysis }) {
  const idx = analysis.years.map((_, i) => i).filter((i) => analysis.hasData[i]);
  if (idx.length === 0) return null;
  const metric = (k: string, i: number) => analysis.metrics[k][i];
  const field = (k: string, i: number) => company.data[String(analysis.years[i])]?.[k] ?? null;
  const rows = (cols: Record<string, (i: number) => number | null>): Row[] =>
    idx.map((i) => ({ year: String(analysis.years[i]), ...Object.fromEntries(Object.entries(cols).map(([k, fn]) => [k, fn(i)])) }));
  const axisFor = (data: Row[], keys: string[]) => niceAxis(data.flatMap((r) => keys.map((k) => r[k] as number | null)));

  const profit = rows({ revenue: (i) => field('revenue', i), ebitda: (i) => metric('ebitda', i), pat: (i) => metric('net_income', i) });
  const margins = rows({ gm: (i) => metric('gross_margin', i), em: (i) => metric('ebitda_margin', i), nm: (i) => metric('net_margin', i) });
  const lever = rows({ nd: (i) => metric('net_debt_to_ebitda', i), de: (i) => metric('debt_to_equity', i) });
  const cash = rows({ cfo: (i) => field('cfo', i), capex: (i) => field('capex', i), fcf: (i) => metric('fcf', i) });

  const aProfit = axisFor(profit, ['revenue', 'ebitda', 'pat']);
  const aMargins = axisFor(margins, ['gm', 'em', 'nm']);
  const aLever = axisFor(lever, ['nd', 'de']);
  const aCash = axisFor(cash, ['cfo', 'capex', 'fcf']);

  const legend = <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 6 }} />;
  const margin = { top: 8, right: 12, left: 0, bottom: 0 };
  const unit = `${company.currency} ${company.unit}`;

  return (
    <div className="charts">
      <ChartCard title="Revenue, EBITDA and profit after tax" note={unit}>
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={profit} margin={margin} barGap={2}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="year" {...axisProps} />
            <YAxis {...axisProps} tickFormatter={tickMoney} domain={aProfit.domain} ticks={aProfit.ticks} width={64} />
            <Tooltip {...tooltipStyle} formatter={tipMoney} />
            {legend}
            <Bar dataKey="revenue" name="Revenue" fill="var(--s1)" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
            <Bar dataKey="ebitda" name="EBITDA" fill="var(--s2)" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
            <Bar dataKey="pat" name="Profit after tax" fill="var(--s3)" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title="Margins" note="share of revenue">
        <ResponsiveContainer width="100%" height={250}>
          <LineChart data={margins} margin={margin}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="year" {...axisProps} />
            <YAxis {...axisProps} tickFormatter={tickPct} domain={aMargins.domain} ticks={aMargins.ticks} width={48} />
            <Tooltip {...tooltipStyle} formatter={tipPct} />
            {legend}
            <Line type="monotone" dataKey="gm" name="Gross margin" stroke="var(--s1)" strokeWidth={2} dot={dotFor('var(--s1)')} activeDot={activeDotFor('var(--s1)')} isAnimationActive={false} />
            <Line type="monotone" dataKey="em" name="EBITDA margin" stroke="var(--s2)" strokeWidth={2} dot={dotFor('var(--s2)')} activeDot={activeDotFor('var(--s2)')} isAnimationActive={false} />
            <Line type="monotone" dataKey="nm" name="Net margin" stroke="var(--s3)" strokeWidth={2} dot={dotFor('var(--s3)')} activeDot={activeDotFor('var(--s3)')} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title="Leverage" note="times">
        <ResponsiveContainer width="100%" height={250}>
          <LineChart data={lever} margin={margin}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="year" {...axisProps} />
            <YAxis {...axisProps} tickFormatter={tickX} domain={aLever.domain} ticks={aLever.ticks} width={48} />
            <Tooltip {...tooltipStyle} formatter={tipX} />
            {legend}
            <Line type="monotone" dataKey="nd" name="Net debt / EBITDA" stroke="var(--s1)" strokeWidth={2} dot={dotFor('var(--s1)')} activeDot={activeDotFor('var(--s1)')} isAnimationActive={false} />
            <Line type="monotone" dataKey="de" name="Borrowings / equity" stroke="var(--s2)" strokeWidth={2} dot={dotFor('var(--s2)')} activeDot={activeDotFor('var(--s2)')} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title="Cash generation and investment" note={unit}>
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={cash} margin={margin} barGap={2}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="year" {...axisProps} />
            <YAxis {...axisProps} tickFormatter={tickMoney} domain={aCash.domain} ticks={aCash.ticks} width={64} />
            <Tooltip {...tooltipStyle} formatter={tipMoney} />
            {legend}
            <Bar dataKey="cfo" name="Operating cash flow" fill="var(--s1)" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
            <Bar dataKey="capex" name="Capital expenditure" fill="var(--s2)" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
            <Bar dataKey="fcf" name="Free cash flow" fill="var(--s3)" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  );
}
