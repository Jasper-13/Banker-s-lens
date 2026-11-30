import { MEMO_NOTE_KEYS, type MemoNotes } from './types';

export const MAX_NOTE = 4000;

/** Read stored or backed up memo notes defensively. Returns undefined when every note is empty. */
export function sanitizeMemoNotes(x: unknown): MemoNotes | undefined {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return undefined;
  const o = x as Record<string, unknown>;
  const out = {} as MemoNotes;
  let any = false;
  for (const k of MEMO_NOTE_KEYS) {
    const v = typeof o[k] === 'string' ? (o[k] as string).slice(0, MAX_NOTE) : '';
    out[k] = v;
    if (v.trim()) any = true;
  }
  return any ? out : undefined;
}
