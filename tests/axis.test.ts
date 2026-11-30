import { describe, expect, it } from 'vitest';
import { niceAxis } from '../src/ui/axis';

describe('niceAxis', () => {
  it('gives round percentage ticks (no 23%, 8% style steps)', () => {
    const a = niceAxis([0.3, 0.2, 0.0123, null]);
    expect(a.ticks).toEqual([0, 0.1, 0.2, 0.3]);
    expect(a.domain).toEqual([0, 0.3]);
  });

  it('includes zero and rounds up for money', () => {
    const a = niceAxis([98500, 48000, 1190]);
    expect(a.domain[0]).toBe(0);
    expect(a.domain[1]).toBe(100000);
    expect(a.ticks).toEqual([0, 50000, 100000]); // raw step 24,625 rounds up to 50,000
  });

  it('handles negatives and keeps zero on the axis', () => {
    const a = niceAxis([9700, -6600, 3100]);
    expect(a.domain[0]).toBeLessThanOrEqual(-6600);
    expect(a.domain[1]).toBeGreaterThanOrEqual(9700);
    expect(a.ticks).toContain(0);
  });

  it('copes with all zeros, no data and all negative values', () => {
    expect(niceAxis([0, 0]).ticks.length).toBeGreaterThan(1);
    expect(niceAxis([null, null]).ticks).toContain(0);
    const neg = niceAxis([-5, -20]);
    expect(neg.domain[1]).toBe(0);
    expect(neg.domain[0]).toBeLessThanOrEqual(-20);
  });
});
