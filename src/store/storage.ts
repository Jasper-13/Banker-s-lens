import type { Company } from '../engine/types';
import { sampleCompany } from '../engine/sample';
import { normalizeCompany } from '../io/backup';
import { sanitizeOverrides, type ParamOverrides } from '../credit/params';
import { sanitizeMacro, type MacroState } from '../macro/indicators';
import { emptyFixedIncome, sanitizeFixedIncome, type FixedIncomeState } from '../fixedincome/instrument';

/**
 * Phase 1 storage: the browser's localStorage. Data never leaves this device and
 * is NOT shared between browsers or devices. Use Backup in the sidebar regularly.
 * A server-side store (for example Supabase) is a later phase if sync is needed.
 */
const KEY = 'bankerlens:v1';

export interface Store {
  companies: Company[];
  activeId: string | null;
  /** Credit parameters the analyst has edited (Phase 2). Everything else uses the defaults. */
  creditParams: ParamOverrides;
  /** Phase 3: macro indicators, manual and live. Shared across companies. */
  macro: MacroState;
  /** Phase 4: bond and bill instruments and benchmark curves. Shared, not tied to a company. */
  fixedIncome: FixedIncomeState;
}

export function seedStore(): Store {
  const s = sampleCompany();
  return { companies: [s], activeId: s.id, creditParams: {}, macro: {}, fixedIncome: emptyFixedIncome() };
}

export function loadStore(): Store {
  if (typeof localStorage === 'undefined') return seedStore();
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
    if (!raw) return seedStore(); // first run: start with the fictional sample
    const parsed = JSON.parse(raw) as { companies?: unknown[]; activeId?: string | null; creditParams?: unknown; macro?: unknown; fixedIncome?: unknown };
    const companies: Company[] = [];
    for (const c of parsed.companies ?? []) {
      try {
        companies.push(normalizeCompany(c));
      } catch {
        /* skip a corrupt record, keep the rest */
      }
    }
    const activeId = companies.some((c) => c.id === parsed.activeId) ? (parsed.activeId as string) : (companies[0]?.id ?? null);
    return { companies, activeId, creditParams: sanitizeOverrides(parsed.creditParams), macro: sanitizeMacro(parsed.macro), fixedIncome: sanitizeFixedIncome(parsed.fixedIncome) };
  } catch {
    // Unreadable data: keep a copy aside so nothing is silently destroyed.
    try {
      if (raw) localStorage.setItem(`${KEY}:corrupt:${Date.now()}`, raw);
    } catch {
      /* ignore */
    }
    return seedStore();
  }
}

/** Returns false if the browser refused the write (storage full or blocked). */
export function saveStore(s: Store): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}
