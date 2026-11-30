import { useCallback, useEffect, useMemo, useState } from 'react';
import { addYearAfter, addYearBefore, analyze, annualised, emptyCompany, removeEdgeYear, setMonths, setValue, type Company } from './engine';
import { makeBackup, parseBackupFull } from './io/backup';
import { analysisToCsv, inputsToCsv } from './io/csv';
import { downloadBlob, safeFilename } from './io/download';
import { loadStore, saveStore, type Store } from './store/storage';
import type { Curve } from './fixedincome/curve';
import type { Instrument } from './fixedincome/instrument';
import { AnalysisView } from './ui/AnalysisView';
import { CreditView } from './ui/credit/CreditView';
import { ExtractView } from './ui/ExtractView';
import { AppraisalView } from './ui/AppraisalView';
import { MemoView } from './ui/MemoView';
import { pendingCount } from './extract/stage';
import { FinancialsGrid, type CellUpdate, type YearOp } from './ui/FinancialsGrid';
import { FixedIncomeView } from './ui/FixedIncomeView';
import { ScreenerView } from './ui/ScreenerView';
import { ValuationView } from './ui/ValuationView';
import { samplePeers } from './engine/sample';
import { screenToCsv } from './io/screenerCsv';
import type { ScreenRow } from './valuation/screen';
import { FlagsView } from './ui/FlagsView';
import { MacroView } from './ui/MacroView';
import { Roadmap } from './ui/Roadmap';
import { ScenariosView } from './ui/ScenariosView';
import { Sidebar } from './ui/Sidebar';

type Tab = 'analysis' | 'financials' | 'extract' | 'flags' | 'credit' | 'memo' | 'appraisal' | 'scenarios' | 'valuation' | 'screener' | 'macro' | 'fixed' | 'roadmap';

/** Tabs that do not depend on a company. They stay usable when no company exists. */
const GLOBAL_TABS: Tab[] = ['screener', 'macro', 'fixed', 'roadmap'];
type Toast = { kind: 'ok' | 'error'; text: string } | null;

const UNITS = ['units', 'thousands', 'millions', 'billions'];
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function readTheme(): 'light' | 'dark' | null {
  try {
    const t = localStorage.getItem('bankerlens:theme');
    return t === 'light' || t === 'dark' ? t : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [store, setStore] = useState<Store>(() => loadStore());
  const [tab, setTab] = useState<Tab>('analysis');
  const [toast, setToast] = useState<Toast>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark' | null>(() => readTheme());

  const company = useMemo(() => store.companies.find((c) => c.id === store.activeId) ?? null, [store]);
  const analysis = useMemo(() => (company ? analyze(company) : null), [company]);
  /** The company as the analysis sees it: a year shorter than 12 months has its income statement and cash flow annualised. Raw figures stay in the Financials and Import tabs. */
  const view = useMemo(() => (company ? annualised(company) : null), [company]);

  useEffect(() => {
    setSaveFailed(!saveStore(store));
  }, [store]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme) root.setAttribute('data-theme', theme);
    else root.removeAttribute('data-theme');
  }, [theme]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === 'error' ? 9000 : 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const ok = (text: string) => setToast({ kind: 'ok', text });
  const fail = (text: string) => setToast({ kind: 'error', text });

  const patch = useCallback((fn: (c: Company) => Company) => {
    setStore((s) => ({ ...s, companies: s.companies.map((c) => (c.id === s.activeId ? fn(c) : c)) }));
  }, []);

  function toggleTheme() {
    const dark = theme ? theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    const next = dark ? 'light' : 'dark';
    setTheme(next);
    try {
      localStorage.setItem('bankerlens:theme', next);
    } catch {
      /* ignore */
    }
  }

  function addCompany(c: Company, goTo: Tab) {
    setStore((s) => ({ ...s, companies: [...s.companies, c], activeId: c.id }));
    setTab(goTo);
  }

  function onSet(updates: CellUpdate[]) {
    patch((c) => updates.reduce((acc, u) => setValue(acc, u.year, u.key, u.value), c));
  }

  function onYears(op: YearOp) {
    patch((c) => {
      if (op === 'addBefore') return addYearBefore(c);
      if (op === 'addAfter') return addYearAfter(c);
      return removeEdgeYear(c, op === 'removeFirst' ? 'first' : 'last');
    });
  }

  function onDelete(id: string) {
    setStore((s) => {
      const companies = s.companies.filter((c) => c.id !== id);
      const activeId = s.activeId === id ? (companies[0]?.id ?? null) : s.activeId;
      return { ...s, companies, activeId };
    });
  }

  async function exportExcel() {
    if (!company) return;
    try {
      const { buildWorkbook, workbookToBytes } = await import('./io/excelExport');
      const bytes = await workbookToBytes(await buildWorkbook(company, store.creditParams, store.macro));
      downloadBlob(`${safeFilename(company.name)}_analysis.xlsx`, new Blob([bytes], { type: XLSX_MIME }));
      ok('Excel workbook downloaded. Formulas are live: change an input and the analysis recalculates.');
    } catch (e) {
      fail(`Could not build the Excel file: ${(e as Error).message}`);
    }
  }

  async function exportFixedIncome(inst: Instrument, curves: Curve[]) {
    try {
      const { buildFixedIncomeWorkbook, fixedIncomeToBytes } = await import('./io/fixedIncomeSheets');
      const { wb } = buildFixedIncomeWorkbook(inst, curves, new Date().toISOString().slice(0, 10));
      downloadBlob(`${safeFilename(inst.name || 'instrument')}_fixed_income.xlsx`, new Blob([await fixedIncomeToBytes(wb)], { type: XLSX_MIME }));
      ok('Excel workbook downloaded. Formulas are live: change a rate, a price or a date and the sheet recalculates.');
    } catch (e) {
      fail(`Could not build the Excel file: ${(e as Error).message}`);
    }
  }

  async function downloadTemplate() {
    try {
      const { buildWorkbook, workbookToBytes } = await import('./io/excelExport');
      const tpl = emptyCompany('Company name');
      const bytes = await workbookToBytes(await buildWorkbook(tpl));
      downloadBlob('BankerLens_template.xlsx', new Blob([bytes], { type: XLSX_MIME }));
      ok('Template downloaded. Fill in the blue cells, save, then use Import Excel files.');
    } catch (e) {
      fail(`Could not build the template: ${(e as Error).message}`);
    }
  }

  async function importExcel(files: File[]) {
    const { parseCompanyWorkbook } = await import('./io/excelImport');
    const added: Company[] = [];
    const failed: string[] = [];
    for (const file of files) {
      try {
        added.push(await parseCompanyWorkbook(await file.arrayBuffer()));
      } catch (e) {
        failed.push(files.length > 1 ? `${file.name}: ${(e as Error).message}` : (e as Error).message);
      }
    }
    if (added.length) {
      setStore((s) => ({ ...s, companies: [...s.companies, ...added], activeId: added[added.length - 1].id }));
      setTab(added.length > 1 ? 'screener' : 'analysis');
    }
    if (files.length === 1) {
      if (added.length) ok(`Imported "${added[0].name}" with ${added[0].years.length} years.`);
      else fail(`Import failed. ${failed[0]}`);
      return;
    }
    if (failed.length === 0) ok(`Imported ${added.length} companies: ${added.map((c) => c.name || 'Untitled').join(', ')}.`);
    else fail(`${added.length ? `Imported ${added.length} of ${files.length} files. ` : 'Import failed. '}Could not import: ${failed.join(' ')}`);
  }

  function loadExamples() {
    setStore((s) => {
      const have = new Set(s.companies.map((c) => c.id));
      const add = samplePeers().filter((c) => !have.has(c.id));
      return add.length ? { ...s, companies: [...s.companies, ...add], activeId: s.activeId ?? add[0].id } : s;
    });
    ok('Two fictional companies added so the screen has something to rank. Delete them when you have entered real ones.');
  }

  async function exportScreenerExcel() {
    try {
      const { buildScreenerWorkbook, screenerToBytes } = await import('./io/screenerSheet');
      const { wb } = buildScreenerWorkbook(store.companies, store.creditParams);
      downloadBlob('BankerLens_cash_flow_screen.xlsx', new Blob([await screenerToBytes(wb)], { type: XLSX_MIME }));
      ok('Excel workbook downloaded. The scores, gates and ranks are live formulas: change a weight or a gate on the Credit parameters sheet and the ranking recalculates.');
    } catch (e) {
      fail(`Could not build the Excel file: ${(e as Error).message}`);
    }
  }

  function exportScreenerCsv(rows: ScreenRow[]) {
    downloadBlob('BankerLens_cash_flow_screen.csv', new Blob([screenToCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    ok('CSV downloaded (cash flow screen).');
  }

  function exportCsv(kind: 'inputs' | 'analysis') {
    if (!company || !analysis) return;
    const text = kind === 'inputs' ? inputsToCsv(company) : analysisToCsv(company, analysis);
    downloadBlob(`${safeFilename(company.name)}_${kind}.csv`, new Blob([text], { type: 'text/csv;charset=utf-8' }));
    ok(`CSV downloaded (${kind}).`);
  }

  function backupAll() {
    downloadBlob(`bankerlens_backup_${new Date().toISOString().slice(0, 10)}.json`, new Blob([makeBackup(store.companies, store.creditParams, store.macro, store.fixedIncome)], { type: 'application/json' }));
    ok(`Backup downloaded (${store.companies.length} companies).`);
  }

  async function restore(file: File) {
    try {
      const { companies: incoming, creditParams, macro, fixedIncome } = parseBackupFull(await file.text());
      setStore((s) => {
        const byId = new Map(s.companies.map((c) => [c.id, c]));
        incoming.forEach((c) => byId.set(c.id, c));
        const companies = [...byId.values()];
        const mergeById = <T extends { id: string }>(have: T[], add: T[]): T[] => {
          const m = new Map(have.map((x) => [x.id, x]));
          add.forEach((x) => m.set(x.id, x));
          return [...m.values()];
        };
        const fi = fixedIncome ? { instruments: mergeById(s.fixedIncome.instruments, fixedIncome.instruments), curves: mergeById(s.fixedIncome.curves, fixedIncome.curves) } : s.fixedIncome;
        return { companies, activeId: s.activeId ?? companies[0]?.id ?? null, creditParams: creditParams ?? s.creditParams, macro: macro ?? s.macro, fixedIncome: fi };
      });
      ok(
        `Restored ${incoming.length} compan${incoming.length === 1 ? 'y' : 'ies'}. Existing companies with the same id were replaced.` +
          (creditParams ? ' Credit parameters were restored too.' : '') +
          (macro ? ' Macro indicators were restored too.' : '') +
          (fixedIncome ? ' Fixed income instruments and curves were merged in.' : ''),
      );
    } catch (e) {
      fail(`Restore failed. ${(e as Error).message}`);
    }
  }

  const latestIdx = analysis ? analysis.hasData.lastIndexOf(true) : -1;
  const latestYear = analysis && latestIdx >= 0 ? analysis.years[latestIdx] : null;
  const flagCount = analysis && latestYear !== null ? analysis.flags.filter((h) => h.year === latestYear).length : 0;

  return (
    <div className="app">
      <Sidebar
        companies={store.companies}
        activeId={store.activeId}
        onSelect={(id) => setStore((s) => ({ ...s, activeId: id }))}
        onNew={() => addCompany(emptyCompany(), 'financials')}
        onDelete={onDelete}
        onImportExcel={importExcel}
        onTemplate={downloadTemplate}
        onBackup={backupAll}
        onRestore={restore}
        onTheme={toggleTheme}
      />

      <main className="main">
        {saveFailed && (
          <div className="banner error" role="alert">
            This browser refused to save your data (storage is full or blocked). Download a backup now so nothing is lost.
          </div>
        )}

        {company && analysis && (
          <>
            {store.companies.length > 1 && (
              <label className="field mobile-only">
                <span>Switch company</span>
                <select value={store.activeId ?? ''} onChange={(e) => setStore((s) => ({ ...s, activeId: e.target.value }))}>
                  {store.companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name || 'Untitled'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <header className="company-head">
              <div className="head-fields">
                <label className="field name">
                  <span>Company</span>
                  <input value={company.name} onChange={(e) => patch((c) => ({ ...c, name: e.target.value }))} placeholder="Company name" />
                </label>
                <label className="field">
                  <span>Sector</span>
                  <input value={company.sector} onChange={(e) => patch((c) => ({ ...c, sector: e.target.value }))} placeholder="e.g. Manufacturing" />
                </label>
                <label className="field narrow">
                  <span>Currency</span>
                  <input value={company.currency} onChange={(e) => patch((c) => ({ ...c, currency: e.target.value.toUpperCase().slice(0, 4) }))} />
                </label>
                <label className="field narrow">
                  <span>Units</span>
                  <select value={company.unit} onChange={(e) => patch((c) => ({ ...c, unit: e.target.value }))}>
                    {(UNITS.includes(company.unit) ? UNITS : [...UNITS, company.unit]).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="head-actions">
                <button className="btn primary" onClick={exportExcel}>
                  Download Excel
                </button>
                <button className="btn" onClick={() => exportCsv('analysis')}>
                  Analysis CSV
                </button>
                <button className="btn" onClick={() => exportCsv('inputs')}>
                  Inputs CSV
                </button>
              </div>
            </header>

            <details className="notes">
              <summary>Notes about this company{company.notes ? ' (has notes)' : ''}</summary>
              <textarea
                value={company.notes}
                onChange={(e) => patch((c) => ({ ...c, notes: e.target.value }))}
                rows={3}
                placeholder="Source of the numbers, audit opinion, auditor, anything you want to remember."
              />
            </details>
          </>
        )}

        <nav className="tabs" role="tablist" aria-label="Sections">
          {(
            [
              ['analysis', 'Analysis'],
              ['financials', 'Financials'],
              ['extract', 'Import PDF'],
              ['flags', 'Red flags'],
              ['credit', 'Credit'],
              ['memo', 'Memos'],
              ['appraisal', 'Business or T-bills'],
              ['scenarios', 'Scenarios'],
              ['valuation', 'Valuation'],
              ['screener', 'Screener'],
              ['macro', 'Macro'],
              ['fixed', 'Fixed income'],
              ['roadmap', 'Roadmap'],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={'tab' + (tab === id ? ' active' : '')} onClick={() => setTab(id)}>
              {label}
              {id === 'flags' && flagCount > 0 && <span className="count">{flagCount}</span>}
            </button>
          ))}
        </nav>

        {tab === 'macro' && <MacroView macro={store.macro} onChange={(next) => setStore((s) => ({ ...s, macro: next }))} />}
        {tab === 'fixed' && <FixedIncomeView state={store.fixedIncome} onChange={(next) => setStore((s) => ({ ...s, fixedIncome: next }))} onExcel={exportFixedIncome} />}
        {tab === 'roadmap' && <Roadmap />}
        {tab === 'screener' && (
          <ScreenerView
            companies={store.companies}
            overrides={store.creditParams}
            onOpen={(id) => {
              setStore((s) => ({ ...s, activeId: id }));
              setTab('valuation');
            }}
            onOverrides={(next) => setStore((s) => ({ ...s, creditParams: next }))}
            onLoadExamples={loadExamples}
            onExcel={exportScreenerExcel}
            onCsv={exportScreenerCsv}
          />
        )}

        {!GLOBAL_TABS.includes(tab) && (!company || !analysis) && (
          <section className="panel empty-state">
            <h2>No company selected</h2>
            <p>Create a company from the sidebar, or import an Excel file filled in on the BankerLens template. The Screener, Macro, Fixed income and Roadmap tabs work without an active company.</p>
            <button className="btn primary" onClick={() => addCompany(emptyCompany(), 'financials')}>
              + New company
            </button>
          </section>
        )}

        {company && analysis && (
          <>
            {tab === 'analysis' && <AnalysisView company={view ?? company} analysis={analysis} />}
            {tab === 'financials' && (
              <>
                {company.extraction && (
                  <section className="panel xt-banner">
                    <p>
                      {pendingCount(company)} figures read from {company.extraction.fileName} are waiting for you to accept them. They are not part of any calculation yet.
                    </p>
                    <button className="btn small" onClick={() => setTab('extract')}>Review them</button>
                  </section>
                )}
                <FinancialsGrid company={company} analysis={analysis} onSet={onSet} onYears={onYears} onMonths={(year, months) => patch((c) => setMonths(c, year, months))} />
              </>
            )}
            {tab === 'extract' && <ExtractView company={company} onCompany={patch} onGoFinancials={() => setTab('financials')} />}
            {tab === 'flags' && <FlagsView analysis={analysis} />}
            {tab === 'credit' && (
              <CreditView
                company={view ?? company}
                analysis={analysis}
                overrides={store.creditParams}
                macro={store.macro}
                onCompany={patch}
                onOverrides={(next) => setStore((s) => ({ ...s, creditParams: next }))}
              />
            )}
            {tab === 'valuation' && (
              <ValuationView
                company={view ?? company}
                analysis={analysis}
                overrides={store.creditParams}
                curves={store.fixedIncome.curves}
                onCompany={patch}
                onOverrides={(next) => setStore((s) => ({ ...s, creditParams: next }))}
              />
            )}
            {tab === 'appraisal' && <AppraisalView company={view ?? company} analysis={analysis} overrides={store.creditParams} macro={store.macro} onCompany={patch} />}
            {tab === 'memo' && <MemoView company={view ?? company} analysis={analysis} overrides={store.creditParams} macro={store.macro} companies={store.companies} onCompany={patch} />}
            {tab === 'scenarios' && (
              <ScenariosView
                company={view ?? company}
                analysis={analysis}
                overrides={store.creditParams}
                macro={store.macro}
                onCompany={patch}
                onOverrides={(next) => setStore((s) => ({ ...s, creditParams: next }))}
              />
            )}
          </>
        )}

      </main>

      {toast && (
        <div className={`toast ${toast.kind}`} role="status">
          <span>{toast.text}</span>
          <button className="icon-btn" aria-label="Dismiss message" onClick={() => setToast(null)}>
            &times;
          </button>
        </div>
      )}
    </div>
  );
}
