import { sanitizeMacro, type MacroState } from './indicators';
import type { LiveSnapshot } from './live';

/** Where the Netlify function lives. Works on a Netlify deploy or under `netlify dev`. */
export const LIVE_ENDPOINT = '/.netlify/functions/macro';

const NOT_AVAILABLE = 'Live data needs the Netlify Function, which is deployed from Git or the Netlify CLI (not by dragging the dist folder) and runs with netlify dev. Enter values by hand here.';

export async function fetchLive(fetchFn: typeof fetch = fetch): Promise<LiveSnapshot> {
  let res: Response;
  try {
    res = await fetchFn(LIVE_ENDPOINT, { headers: { accept: 'application/json' } });
  } catch {
    throw new Error('Could not reach the live data service. Check your connection.');
  }
  if (res.status === 404) throw new Error(NOT_AVAILABLE);
  if (!res.ok) throw new Error(`The live data service answered with status ${res.status}.`);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    // A static host answers every unknown address with the app page, which is not data.
    throw new Error(NOT_AVAILABLE);
  }
  const o = body as Partial<LiveSnapshot> | null;
  if (!o || typeof o.fetchedAt !== 'string' || typeof o.items !== 'object' || !o.items) throw new Error('The live data service sent an unexpected answer.');
  return { fetchedAt: o.fetchedAt, items: o.items, errors: o.errors && typeof o.errors === 'object' ? o.errors : {} };
}

/** Put fetched values into the macro state as live entries. Manual entries are never touched. */
export function applySnapshot(state: MacroState, snap: LiveSnapshot): MacroState {
  const incoming: MacroState = {};
  for (const [key, it] of Object.entries(snap.items)) incoming[key] = { live: { value: it.value, asOf: it.asOf, source: it.source, fetchedAt: snap.fetchedAt } };
  const clean = sanitizeMacro(incoming);
  const next: MacroState = { ...state };
  for (const [key, e] of Object.entries(clean)) next[key] = { ...(state[key]?.manual ? { manual: state[key].manual } : {}), live: e.live };
  return next;
}
