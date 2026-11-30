import { useState, type KeyboardEvent } from 'react';
import { parseNum } from '../../engine/format';
import { BASIS_LABEL, type Basis } from '../../credit/params';

export type NumUnit = 'money' | 'pct' | 'plain';

function shownText(v: number | null, unit: NumUnit): string {
  if (v === null || !Number.isFinite(v)) return '';
  if (unit === 'pct') return String(+(v * 100).toFixed(4));
  if (unit === 'money') return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return String(+v.toFixed(6));
}

function rawText(v: number | null, unit: NumUnit): string {
  if (v === null || !Number.isFinite(v)) return '';
  if (unit === 'pct') return String(+(v * 100).toFixed(4));
  return String(+v.toFixed(6));
}

/**
 * A text box that keeps exactly what is typed, spaces included, while it has focus.
 * The saved value may be tidied (trimmed) by the store; showing that tidied value back on every key
 * would swallow each space as it is typed, so the typed text is held as a draft until the box loses focus.
 */
export function TextBox({
  value,
  onCommit,
  label,
  type = 'text',
  maxLength,
  placeholder,
  accept,
}: {
  value: string;
  onCommit: (t: string) => void;
  label: string;
  type?: 'text' | 'date';
  maxLength?: number;
  placeholder?: string;
  /** Return false to ignore a typed value, for example a half typed date. */
  accept?: (t: string) => boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      aria-label={label}
      type={type}
      value={draft ?? value}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(e) => {
        const t = e.target.value;
        if (accept && !accept(t)) return;
        setDraft(t);
        onCommit(t);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

/** A number box that shows nice formatting at rest and raw text while typing. Commits on blur or Enter. */
export function NumberBox({
  value,
  unit,
  onCommit,
  label,
  placeholder,
  suffix,
  wide,
}: {
  value: number | null;
  unit: NumUnit;
  onCommit: (v: number | null) => void;
  label: string;
  placeholder?: string;
  suffix?: string;
  wide?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    if (draft === null) return;
    const parsed = parseNum(draft);
    setDraft(null);
    if (parsed === undefined) return; // unreadable: keep the old value
    if (parsed === null) {
      if (value !== null) onCommit(null);
      return;
    }
    const next = unit === 'pct' ? Number((parsed / 100).toPrecision(12)) : parsed;
    if (next !== value) onCommit(next);
  }

  return (
    <span className={'numbox' + (wide ? ' wide' : '')}>
      <input
        aria-label={label}
        inputMode="decimal"
        value={draft ?? shownText(value, unit)}
        placeholder={placeholder}
        onFocus={(e) => {
          setDraft(rawText(value, unit));
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
      />
      {suffix && <span className="suffix">{suffix}</span>}
    </span>
  );
}

const BASIS_GLYPH: Record<Basis, string> = { cbn: '◆', ifrs: '■', assumption: '◇' };

export function BasisBadge({ basis }: { basis: Basis }) {
  return (
    <span className={`basis basis-${basis}`} title={BASIS_LABEL[basis]}>
      <span aria-hidden="true">{BASIS_GLYPH[basis]}</span> {BASIS_LABEL[basis]}
    </span>
  );
}

export function PassMark({ v }: { v: number | null }) {
  if (v === null) return <span className="mark none">– Not tested</span>;
  return v === 1 ? <span className="mark pass">✓ Pass</span> : <span className="mark fail">✕ Breach</span>;
}
