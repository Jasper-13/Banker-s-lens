/**
 * Round, human-friendly chart axis: always includes zero, about 4 steps, with steps of
 * 1, 2, 5 or 10 times a power of ten. Handles negatives and all-zero data.
 */
export function niceAxis(values: (number | null)[]): { domain: [number, number]; ticks: number[] } {
  const nums = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const lo = Math.min(0, ...nums);
  let hi = Math.max(0, ...nums);
  if (hi === lo) hi = lo + 1;
  const raw = (hi - lo) / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const min = Math.floor(lo / step + 1e-9) * step;
  const max = Math.ceil(hi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let t = min; t <= max + step / 2; t += step) ticks.push(Number(t.toFixed(10)));
  return { domain: [Number(min.toFixed(10)), Number(max.toFixed(10))], ticks };
}
