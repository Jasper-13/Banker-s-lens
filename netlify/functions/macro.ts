/**
 * Netlify Function: fetches the live macro indicators that have a free source (see src/macro/live.ts).
 * The FRED key lives only in the Netlify environment variable FRED_API_KEY, never in the app code.
 * Called by the browser at /.netlify/functions/macro. No data from the user is sent or stored.
 */
import { fetchSnapshot, type FetchFn } from '../../src/macro/live';

export default async (): Promise<Response> => {
  const snapshot = await fetchSnapshot(fetch as unknown as FetchFn, { FRED_API_KEY: process.env.FRED_API_KEY });
  return new Response(JSON.stringify(snapshot), {
    status: 200,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
};
