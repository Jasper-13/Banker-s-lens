import { useRef } from 'react';
import type { Company } from '../engine';

interface Props {
  companies: Company[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onImportExcel: (files: File[]) => void;
  onTemplate: () => void;
  onBackup: () => void;
  onRestore: (file: File) => void;
  onTheme: () => void;
}

export function Sidebar(p: Props) {
  const xlsxRef = useRef<HTMLInputElement>(null);
  const jsonRef = useRef<HTMLInputElement>(null);

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          BL
        </div>
        <div>
          <div className="brand-name">BankerLens</div>
          <div className="brand-sub">Credit and investment workbench</div>
        </div>
      </div>

      <button className="btn primary block" onClick={p.onNew}>
        + New company
      </button>

      <div className="side-label">Companies</div>
      <ul className="company-list">
        {p.companies.length === 0 && <li className="muted pad">No companies yet.</li>}
        {p.companies.map((c) => (
          <li key={c.id} className={c.id === p.activeId ? 'active' : ''}>
            <button className="company-btn" onClick={() => p.onSelect(c.id)}>
              <span className="company-name">{c.name || 'Untitled'}</span>
              <span className="muted small-text">
                {c.years[0]} to {c.years[c.years.length - 1]}
              </span>
            </button>
            <button
              className="icon-btn"
              title={`Delete ${c.name}`}
              aria-label={`Delete ${c.name}`}
              onClick={() => {
                if (window.confirm(`Delete "${c.name}"? This cannot be undone unless you have a backup.`)) p.onDelete(c.id);
              }}
            >
              &times;
            </button>
          </li>
        ))}
      </ul>

      <div className="side-label">Data</div>
      <div className="side-actions">
        <button className="btn ghost block" onClick={() => xlsxRef.current?.click()}>
          Import Excel files
        </button>
        <button className="btn ghost block" onClick={p.onTemplate}>
          Download Excel template
        </button>
        <button className="btn ghost block" onClick={p.onBackup}>
          Backup all (JSON)
        </button>
        <button className="btn ghost block" onClick={() => jsonRef.current?.click()}>
          Restore backup
        </button>
      </div>
      <input
        ref={xlsxRef}
        type="file"
        accept=".xlsx"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) p.onImportExcel(files);
          e.target.value = '';
        }}
      />
      <input
        ref={jsonRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) p.onRestore(f);
          e.target.value = '';
        }}
      />

      <button className="btn ghost block" onClick={p.onTheme}>
        Switch light / dark
      </button>
      <p className="side-note">Saved in this browser only. Back up regularly, and before clearing browser data.</p>
    </aside>
  );
}
