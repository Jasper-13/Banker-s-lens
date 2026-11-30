import { afterEach, describe, expect, it, vi } from 'vitest';
import { applySnapshot, fetchLive } from '../src/macro/client';
import {
  INDICATORS,
  INDICATOR_BY_KEY,
  ageDays,
  allEffective,
  effective,
  isIsoDate,
  macroValues,
  sanitizeMacro,
  setManual,
  type MacroState,
} from '../src/macro/indicators';
import { FX_URL, fetchSnapshot, fredUrl, parseFred, parseFx, type FetchFn } from '../src/macro/live';
import handler from '../netlify/functions/macro';

const TODAY = '2026-11-10';
const mpr = INDICATOR_BY_KEY.mpr;

describe('indicator definitions', () => {
  it('have unique keys, a pointer to where to look, and no values typed in', () => {
    expect(new Set(INDICATORS.map((d) => d.key)).size).toBe(INDICATORS.length);
    for (const d of INDICATORS) {
      expect(d.where.length, d.key).toBeGreaterThan(10);
      expect(d.staleDays, d.key).toBeGreaterThan(0);
      for (const t of [d.label, d.where, d.unit]) expect(t.includes('—') || t.includes('–') || t.includes(' - '), t).toBe(false);
      expect('value' in d, d.key).toBe(false);
    }
  });

  it('start empty: nothing is in use until the analyst enters or fetches a value', () => {
    for (const e of allEffective({}, TODAY)) {
      expect(e.value, e.key).toBeNull();
      expect(e.mode).toBe('none');
    }
    expect(Object.values(macroValues({})).every((v) => v === null)).toBe(true);
  });

  it('cover the domestic and global list in the roadmap, and name a live source only where one exists', () => {
    for (const k of ['mpr', 'inflation', 'fx_official', 'fx_parallel', 'tbill_364', 'fgn_10y', 'reserves', 'fed_funds', 'usd_index', 'brent']) expect(INDICATOR_BY_KEY[k], k).toBeDefined();
    for (const k of ['mpr', 'inflation', 'fx_parallel', 'tbill_364', 'fgn_10y', 'reserves']) expect(INDICATOR_BY_KEY[k].live, k).toBeUndefined();
    expect(INDICATOR_BY_KEY.brent.live).toEqual({ provider: 'fred', id: 'DCOILBRENTEU', scale: 1 });
  });
});

describe('value in use', () => {
  const manual = { manual: { value: 0.27, asOf: '2026-10-01', source: 'CBN MPC communique' } };
  const live = { live: { value: 0.3, asOf: '2026-11-09', source: 'FRED', fetchedAt: '2026-11-10T08:00:00Z' } };

  it('a manual value beats a live one', () => {
    const e = effective(mpr, { ...manual, ...live }, TODAY);
    expect(e.value).toBe(0.27);
    expect(e.mode).toBe('manual');
  });

  it('falls back to the live value when the manual value is cleared', () => {
    const e = effective(mpr, { manual: { value: null, asOf: '2026-10-01', source: 'x' }, ...live }, TODAY);
    expect(e.value).toBe(0.3);
    expect(e.mode).toBe('live');
    expect(e.complete).toBe(true);
  });

  it('flags a manual value that has no source or no date as incomplete, but still uses it', () => {
    const e1 = effective(mpr, { manual: { value: 0.27, asOf: '', source: 'CBN' } }, TODAY);
    const e2 = effective(mpr, { manual: { value: 0.27, asOf: '2026-10-01', source: '  ' } }, TODAY);
    for (const e of [e1, e2]) {
      expect(e.value).toBe(0.27);
      expect(e.complete).toBe(false);
    }
  });

  it('marks a value stale once it is older than the indicator allows', () => {
    const old = { manual: { value: 0.27, asOf: '2026-05-01', source: 'CBN' } }; // 193 days, limit 120
    const recent = { manual: { value: 0.27, asOf: '2026-09-01', source: 'CBN' } }; // 70 days
    expect(effective(mpr, old, TODAY).stale).toBe(true);
    expect(effective(mpr, recent, TODAY).stale).toBe(false);
    expect(effective(INDICATOR_BY_KEY.fx_official, { manual: { value: 1500, asOf: '2026-11-04', source: 'x' } }, TODAY).stale).toBe(true); // 6 days, limit 5
  });

  it('computes whole days between dates and rejects bad dates', () => {
    expect(ageDays('2026-11-01', TODAY)).toBe(9);
    expect(ageDays('2026-02-30', TODAY)).toBeNull();
    expect(isIsoDate('2026-11-10')).toBe(true);
    expect(isIsoDate('10/11/2026')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
  });

  it('macroValues gives the value in use per key', () => {
    const state: MacroState = { mpr: manual, brent: live };
    const v = macroValues(state);
    expect(v.mpr).toBe(0.27);
    expect(v.brent).toBe(0.3);
    expect(v.inflation).toBeNull();
  });
});

describe('storage and editing', () => {
  it('drops unknown indicators and unusable values, keeps good ones', () => {
    const clean = sanitizeMacro({
      mpr: { manual: { value: 0.27, asOf: '2026-10-01', source: 'CBN' } },
      bogus: { manual: { value: 1, asOf: '2026-10-01', source: 'x' } },
      brent: { manual: { value: 'x', asOf: 'not a date', source: 5 }, live: { value: Infinity, asOf: '2026-11-01' } },
      gold: { live: { value: 2000, asOf: '2026-11-01', source: 's', fetchedAt: 't' } },
    });
    expect(Object.keys(clean).sort()).toEqual(['gold', 'mpr']);
    expect(sanitizeMacro('nonsense')).toEqual({});
    expect(sanitizeMacro(null)).toEqual({});
  });

  it('setManual builds an entry up and removes it when everything is cleared, without touching live data', () => {
    let s: MacroState = {};
    s = setManual(s, 'mpr', { value: 0.25 });
    s = setManual(s, 'mpr', { asOf: '2026-10-01', source: 'CBN' });
    expect(s.mpr.manual).toEqual({ value: 0.25, asOf: '2026-10-01', source: 'CBN' });
    s = setManual(s, 'mpr', { value: null, asOf: '', source: '' });
    expect(s.mpr).toBeUndefined();

    const withLive: MacroState = { brent: { live: { value: 80, asOf: '2026-11-09', source: 'FRED', fetchedAt: 't' }, manual: { value: 85, asOf: '2026-11-09', source: 'ICE' } } };
    const cleared = setManual(withLive, 'brent', { value: null, asOf: '', source: '' });
    expect(cleared.brent.manual).toBeUndefined();
    expect(cleared.brent.live?.value).toBe(80);
  });
});

describe('live providers (fixed responses, no network)', () => {
  const fredOk = (rows: [string, string][]) => ({ observations: rows.map(([date, value]) => ({ date, value })) });

  it('builds the FRED request with the key and newest-first order', () => {
    const u = new URL(fredUrl('DGS10', 'abc123'));
    expect(u.origin + u.pathname).toBe('https://api.stlouisfed.org/fred/series/observations');
    expect(u.searchParams.get('series_id')).toBe('DGS10');
    expect(u.searchParams.get('api_key')).toBe('abc123');
    expect(u.searchParams.get('file_type')).toBe('json');
    expect(u.searchParams.get('sort_order')).toBe('desc');
  });

  it('takes the latest usable FRED observation, skips missing dots and scales percentages to fractions', () => {
    const r = parseFred(fredOk([['2026-11-09', '.'], ['2026-11-08', '.'], ['2026-11-06', '4.25'], ['2026-11-05', '4.5']]), 0.01);
    expect(r).toEqual({ value: 0.0425, asOf: '2026-11-06' });
    // order of the rows does not matter
    expect(parseFred(fredOk([['2026-11-05', '4.5'], ['2026-11-06', '4.25']]), 0.01)?.asOf).toBe('2026-11-06');
    expect(parseFred(fredOk([['2026-11-06', '81.2']]), 1)?.value).toBe(81.2);
  });

  it('returns null for an unusable FRED answer', () => {
    expect(parseFred({ error_code: 400, error_message: 'bad' }, 1)).toBeNull();
    expect(parseFred(fredOk([['2026-11-06', '.']]), 1)).toBeNull();
    expect(parseFred(null, 1)).toBeNull();
  });

  it('reads the naira rate and its update date from the exchange rate response', () => {
    const body = { result: 'success', base_code: 'USD', time_last_update_unix: 1_794_000_000, rates: { NGN: 1234.5, EUR: 0.9 } };
    const r = parseFx(body, 'NGN');
    expect(r?.value).toBe(1234.5);
    expect(r?.asOf).toBe(new Date(1_794_000_000 * 1000).toISOString().slice(0, 10));
    expect(parseFx({ ...body, result: 'error' }, 'NGN')).toBeNull();
    expect(parseFx({ ...body, rates: {} }, 'NGN')).toBeNull();
    expect(parseFx({ ...body, rates: { NGN: -1 } }, 'NGN')).toBeNull();
  });

  const mockFetch = (map: Record<string, unknown | Error | number>): FetchFn => async (url) => {
    const key = Object.keys(map).find((k) => url.startsWith(k));
    if (!key) throw new Error('unexpected url ' + url);
    const v = map[key];
    if (v instanceof Error) throw v;
    if (typeof v === 'number') return { ok: false, status: v, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => v };
  };

  it('fetches every live indicator, and one failure never blocks the others', async () => {
    const f = mockFetch({
      'https://api.stlouisfed.org/fred/series/observations?series_id=DFF': fredOk([['2026-11-09', '4.33']]),
      'https://api.stlouisfed.org/fred/series/observations?series_id=DGS10': 500,
      'https://api.stlouisfed.org/fred/series/observations?series_id=DTWEXBGS': fredOk([['2026-11-06', '120.5']]),
      'https://api.stlouisfed.org/fred/series/observations?series_id=DCOILBRENTEU': fredOk([['2026-11-09', '.']]),
      [FX_URL]: { result: 'success', time_last_update_unix: 1_794_000_000, rates: { NGN: 1500 } },
    });
    const snap = await fetchSnapshot(f, { FRED_API_KEY: 'secretkey' }, new Date('2026-11-10T08:00:00Z'));
    expect(snap.fetchedAt).toBe('2026-11-10T08:00:00.000Z');
    expect(snap.items.fed_funds.value).toBe(0.0433);
    expect(snap.items.fed_funds.source).toContain('DFF');
    expect(snap.items.usd_index.value).toBe(120.5);
    expect(snap.items.fx_official.value).toBe(1500);
    expect(Object.keys(snap.errors).sort()).toEqual(['brent', 'ust_10y']);
    expect(snap.errors.ust_10y).toContain('500');
  });

  it('works without a FRED key for the exchange rate, and says what is missing', async () => {
    const f = mockFetch({ [FX_URL]: { result: 'success', time_last_update_unix: 1_794_000_000, rates: { NGN: 1500 } } });
    const snap = await fetchSnapshot(f, {}, new Date());
    expect(snap.items.fx_official.value).toBe(1500);
    expect(snap.errors.fed_funds).toContain('FRED_API_KEY');
    expect(Object.keys(snap.items)).toEqual(['fx_official']);
  });

  it('never leaks the key in an error', async () => {
    const f: FetchFn = async (url) => {
      throw new Error(`network down for ${url}`);
    };
    const snap = await fetchSnapshot(f, { FRED_API_KEY: 'secretkey' });
    expect(JSON.stringify(snap)).not.toContain('secretkey');
    expect(snap.errors.fed_funds).toContain('[key]');
  });
});

describe('Netlify function and browser client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.FRED_API_KEY;
  });

  it('the function returns the snapshot as JSON and sends no secret', async () => {
    process.env.FRED_API_KEY = 'secretkey';
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.startsWith('https://open.er-api.com')) return { ok: true, status: 200, json: async () => ({ result: 'success', time_last_update_unix: 1_794_000_000, rates: { NGN: 1500 } }) };
      return { ok: true, status: 200, json: async () => ({ observations: [{ date: '2026-11-09', value: '4.0' }] }) };
    });
    const res = await handler();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    const text = await res.text();
    expect(text).not.toContain('secretkey');
    const snap = JSON.parse(text);
    expect(snap.items.fed_funds.value).toBe(0.04);
    expect(snap.items.fx_official.value).toBe(1500);
  });

  it('the client turns a 404 into a plain explanation and a bad body into an error', async () => {
    await expect(fetchLive((async () => new Response('', { status: 404 })) as typeof fetch)).rejects.toThrow(/Netlify/);
    await expect(fetchLive((async () => new Response('<html></html>', { status: 200 })) as typeof fetch)).rejects.toThrow(/Netlify/);
    await expect(fetchLive((async () => new Response('{"a":1}', { status: 200 })) as typeof fetch)).rejects.toThrow(/unexpected/);
    await expect(fetchLive((async () => { throw new Error('offline'); }) as typeof fetch)).rejects.toThrow(/connection/);
  });

  it('applying a snapshot adds live entries and never touches manual ones', () => {
    const state: MacroState = { mpr: { manual: { value: 0.25, asOf: '2026-10-01', source: 'CBN' } }, brent: { manual: { value: 85, asOf: '2026-11-01', source: 'ICE' } } };
    const next = applySnapshot(state, {
      fetchedAt: '2026-11-10T08:00:00Z',
      items: { brent: { value: 80, asOf: '2026-11-09', source: 'FRED series DCOILBRENTEU' }, fed_funds: { value: 0.0433, asOf: '2026-11-09', source: 'FRED series DFF' }, bogus: { value: 1, asOf: '2026-11-09', source: 'x' } },
      errors: {},
    });
    expect(next.mpr).toEqual(state.mpr);
    expect(next.brent.manual?.value).toBe(85);
    expect(next.brent.live?.value).toBe(80);
    expect(next.fed_funds.live?.fetchedAt).toBe('2026-11-10T08:00:00Z');
    expect(next.bogus).toBeUndefined();
    expect(macroValues(next).brent).toBe(85);
  });
});
