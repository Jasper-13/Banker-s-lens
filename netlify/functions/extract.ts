/**
 * Netlify Function: reads a PDF financial statement with Claude and returns the figures it found.
 * The logic is in src/extract/server.ts so it can be tested. Environment variables (Netlify, Site configuration):
 *   ANTHROPIC_API_KEY     your Anthropic API key. Never put it in the code.
 *   EXTRACT_ACCESS_CODE   a code you choose. The app asks for it before sending a PDF, so nobody else can spend your key.
 *   ANTHROPIC_MODEL       optional, to override the default model.
 */
import { handleExtract, type ServerFetch } from '../../src/extract/server';

export default async (req: Request): Promise<Response> => {
  const result = await handleExtract(
    { method: req.method, accessCode: req.headers.get('x-access-code'), bodyText: req.method === 'POST' ? await req.text() : '' },
    { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, EXTRACT_ACCESS_CODE: process.env.EXTRACT_ACCESS_CODE, ANTHROPIC_MODEL: process.env.ANTHROPIC_MODEL },
    fetch as unknown as ServerFetch,
  );
  return new Response(JSON.stringify(result.body), { status: result.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
};
