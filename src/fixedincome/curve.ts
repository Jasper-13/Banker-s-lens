import { isIsoDate, ageDays } from '../macro/indicators';

/**
 * A benchmark curve the analyst types in, for example the FGN curve or the US Treasury curve. Nothing is
 * pre-filled. Each curve carries a source and an as-of date, like every other input in the app.
 * Yields are fractions (0.18 means 18%). The spread to a curve is the bond yield less the curve yield at the
 * bond's remaining life, read by straight line interpolation between the two nearest points.
 */
export interface CurvePoint {
  /** Years to maturity. */
  years: number | null;
  yield: number | null;
}

export interface Curve {
  id: string;
  name: string;
  asOf: string;
  source: string;
  points: CurvePoint[];
}

/** A curve older than this many days is shown as stale. An illustrative choice, not a rule. */
export const CURVE_STALE_DAYS = 14;
export const MAX_CURVE_POINTS = 40;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function newCurveId(): string {
  return 'cv_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

export function emptyCurve(name = 'New curve'): Curve {
  return { id: newCurveId(), name, asOf: '', source: '', points: [{ years: null, yield: null }, { years: null, yield: null }] };
}

/** Complete points only (both numbers set, years above zero), sorted by years. */
export function usablePoints(c: Curve): { years: number; yield: number }[] {
  return c.points
    .filter((p): p is { years: number; yield: number } => isNum(p.years) && isNum(p.yield) && p.years > 0)
    .sort((a, b) => a.years - b.years);
}

export function curveIssues(c: Curve, today?: string): string[] {
  const out: string[] = [];
  const pts = usablePoints(c);
  if (pts.length < 2) out.push('Needs at least two points.');
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].years === pts[i - 1].years) {
      out.push('Two points have the same maturity.');
      break;
    }
  }
  if (!isIsoDate(c.asOf) || c.source.trim().length === 0) out.push('Needs a source and an as-of date.');
  else if (today) {
    const age = ageDays(c.asOf, today);
    if (age !== null && age > CURVE_STALE_DAYS) out.push(`Stale: ${age} days old.`);
  }
  return out;
}

/** Straight line interpolation. Null outside the first and last point, or when the points cannot be used. */
export function interpolate(c: Curve, years: number): number | null {
  const pts = usablePoints(c);
  if (pts.length < 2 || !Number.isFinite(years)) return null;
  for (let i = 1; i < pts.length; i++) if (pts[i].years === pts[i - 1].years) return null;
  if (years < pts[0].years || years > pts[pts.length - 1].years) return null;
  for (let i = 1; i < pts.length; i++) {
    if (years <= pts[i].years) {
      const a = pts[i - 1];
      const b = pts[i];
      return a.yield + ((b.yield - a.yield) * (years - a.years)) / (b.years - a.years);
    }
  }
  return null;
}

export function sanitizeCurve(raw: unknown): Curve | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const pts: CurvePoint[] = [];
  if (Array.isArray(o.points)) {
    for (const p of o.points.slice(0, MAX_CURVE_POINTS)) {
      if (!p || typeof p !== 'object') continue;
      const q = p as Record<string, unknown>;
      pts.push({ years: isNum(q.years) && q.years > 0 && q.years <= 100 ? q.years : null, yield: isNum(q.yield) && q.yield > -1 && q.yield < 10 ? q.yield : null });
    }
  }
  return {
    id: typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : newCurveId(),
    name: typeof o.name === 'string' ? o.name.slice(0, 80) : 'Curve',
    asOf: typeof o.asOf === 'string' && isIsoDate(o.asOf) ? o.asOf : '',
    source: typeof o.source === 'string' ? o.source.slice(0, 300) : '',
    points: pts,
  };
}
