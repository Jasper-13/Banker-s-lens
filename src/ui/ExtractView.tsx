import { Fragment, useMemo, useState } from 'react';
import { FIELDS, SECTIONS } from '../engine/fields';
import type { Company } from '../engine/types';
import { yearChecks } from '../extract/checks';
import { extractFromPdf } from '../extract/client';
import { parseExtraction } from '../extract/parse';
import { acceptCells, allRefs, cleanRefs, discardBatch, editPending, overwrites, pendingCount, rejectCells, setBatch, type CellRef } from '../extract/stage';
import { ExtractError } from '../extract/types';

interface Props {
  company: Company;
  onCompany: (fn: (c: Company) => Company) => void;
  onGoFinancials: () => void;
}

const CODE_KEY = 'bankerlens:extractCode';
const num = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

function savedCode(): string {
  try {
    return localStorage.getItem(CODE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function ExtractView({ company, onCompany, onGoFinancials }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [code, setCode] = useState(savedCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const batch = company.extraction;
  const checks = useMemo(() => (company.extraction ? yearChecks(company) : {}), [company]);
  const years = batch
    ? Object.keys(batch.cells)
        .map(Number)
        .sort((a, b) => a - b)
    : [];
  const waiting = pendingCount(company);
  const clean = cleanRefs(company);

  async function run() {
    if (!file) return;
    if (batch && !window.confirm('Reading a new PDF replaces the figures still waiting for review. Continue?')) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const { input, model } = await extractFromPdf(file, code.trim(), (url, init) => fetch(url, init));
      const next = parseExtraction(input, { fileName: file.name, model, companyUnit: company.unit });
      try {
        localStorage.setItem(CODE_KEY, code.trim());
      } catch {
        /* the code just has to be typed again next time */
      }
      onCompany((c) => setBatch(c, next));
    } catch (e) {
      setError(e instanceof ExtractError ? e.message : 'Something went wrong while reading the PDF. Try again, or enter the figures by hand.');
    } finally {
      setBusy(false);
    }
  }

  function accept(refs: CellRef[]) {
    if (!refs.length) return;
    const before = pendingCount(company);
    onCompany((c) => acceptCells(c, refs));
    setDone(`Accepted ${Math.min(refs.length, before)} figure${refs.length === 1 ? '' : 's'}. They are now in the Financials tab.`);
  }

  function acceptAll() {
    const risky = allRefs(company).filter((r) => !clean.some((k) => k.year === r.year && k.key === r.key)).length;
    if (risky > 0 && !window.confirm(`${risky} of these figures have a warning or would replace a figure you already entered. Accept them anyway?`)) return;
    accept(allRefs(company));
  }

  const currencyClash = batch?.detected.currency && batch.detected.currency !== company.currency;

  return (
    <>
      <section className="panel">
        <h2>Read a PDF statement</h2>
        <p className="muted">
          Pick a PDF with the income statement, balance sheet and cash flow statement. Claude reads the figures and shows them below with the page each came from. Nothing reaches your Financials tab or any calculation until you accept it.
        </p>
        <p className="muted small-text">
          If the statements cover less than 12 months (an interim report), accept the figures, then set the months for that year on the Financials tab. The app does not read the period from the PDF.
        </p>
        <p className="xt-notice">
          Reading sends the PDF to Anthropic through this site. Do not send a document you are not allowed to share. Your other data does not leave this browser. Keep the PDF under about 4 MB: save only the pages with the statements if it is larger.
        </p>
        <div className="xt-form">
          <label>
            PDF file
            <input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <label>
            Access code
            <input type="password" value={code} autoComplete="off" onChange={(e) => setCode(e.target.value)} />
            <span className="muted">The code you set as EXTRACT_ACCESS_CODE in Netlify.</span>
          </label>
          <label className="xt-check">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> I understand the PDF is sent to Anthropic to be read.
          </label>
          <div className="btn-row">
            <button className="btn primary" disabled={!file || !agreed || !code.trim() || busy} onClick={run}>
              {busy ? 'Reading the PDF…' : 'Read figures'}
            </button>
          </div>
        </div>
        {error && (
          <p className="xt-error" role="alert">
            {error}
          </p>
        )}
        {done && !batch && (
          <p className="xt-done" role="status">
            {done} <button className="btn small" onClick={onGoFinancials}>Open Financials</button>
          </p>
        )}
      </section>

      {batch && (
        <section className="panel">
          <h2>Review the figures</h2>
          <p className="muted">
            From {batch.fileName}, read {batch.extractedAt.slice(0, 10)} by {batch.model || 'Claude'}. {waiting} figure{waiting === 1 ? '' : 's'} waiting. Check each one against the PDF. You can type over a figure before accepting it.
          </p>
          <p className="muted">
            The statements say: {batch.detected.name || 'no company name'}, {batch.detected.currency || 'no currency'}, {batch.detected.unit || 'no unit'}. This company is set to {company.currency}, {company.unit}.
          </p>
          {currencyClash && <p className="xt-error">The statements are in {batch.detected.currency} but this company is set to {company.currency}. Figures are never converted between currencies. Check before accepting.</p>}
          {batch.conversion && <p className="xt-warn">{batch.conversion}</p>}
          {batch.notes && <p className="muted">Note from the reader: {batch.notes}</p>}
          {Object.entries(checks).map(([y, msgs]) => (
            <p key={y} className="xt-warn">
              <strong>{y}:</strong> {msgs.join(' ')}
            </p>
          ))}

          <div className="btn-row">
            <button className="btn primary" disabled={clean.length === 0} onClick={() => accept(clean)}>
              Accept {clean.length} clean figure{clean.length === 1 ? '' : 's'}
            </button>
            <button className="btn" onClick={acceptAll}>Accept all {waiting}</button>
            <button className="btn ghost" onClick={() => onCompany(discardBatch)}>Discard all</button>
          </div>
          {done && (
            <p className="xt-done" role="status">
              {done} <button className="btn small" onClick={onGoFinancials}>Open Financials</button>
            </p>
          )}

          <div className="xt-scroll">
            <table className="xt">
              <thead>
                <tr>
                  <th>Line</th>
                  {years.map((y) => (
                    <th key={y} className="num">{y}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SECTIONS.map((sec) => {
                  const rows = FIELDS.filter((f) => f.section === sec.id && years.some((y) => batch.cells[String(y)]?.[f.key]));
                  if (rows.length === 0) return null;
                  return (
                    <Fragment key={sec.id}>
                      <tr className="xt-sec">
                        <th colSpan={years.length + 1}>{sec.title}</th>
                      </tr>
                      {rows.map((f) => (
                        <tr key={f.key}>
                          <th scope="row">{f.label}</th>
                          {years.map((y) => {
                            const ref: CellRef = { year: y, key: f.key };
                            const p = batch.cells[String(y)]?.[f.key];
                            if (!p) {
                              const cur = company.data[String(y)]?.[f.key];
                              return (
                                <td key={y} className="num muted">
                                  {cur === undefined ? '' : num.format(cur)}
                                </td>
                              );
                            }
                            const cur = company.data[String(y)]?.[f.key];
                            return (
                              <td key={y} className={'num xt-cell' + (p.warnings.length ? ' warn' : '')}>
                                <input
                                  key={p.value}
                                  className="xt-input"
                                  type="number"
                                  step="any"
                                  defaultValue={p.value}
                                  aria-label={`${f.label}, ${y}`}
                                  title={[p.page ? `Page ${p.page}` : '', p.evidence ?? ''].filter(Boolean).join(': ')}
                                  onBlur={(e) => {
                                    const n = Number(e.target.value);
                                    if (e.target.value !== '' && Number.isFinite(n) && n !== p.value) onCompany((c) => editPending(c, ref, n));
                                  }}
                                />
                                <span className="xt-btns">
                                  <button className="btn small" aria-label={`Accept ${f.label}, ${y}`} onClick={() => accept([ref])}>✓</button>
                                  <button className="btn small ghost" aria-label={`Reject ${f.label}, ${y}`} onClick={() => onCompany((c) => rejectCells(c, [ref]))}>✕</button>
                                </span>
                                {p.page !== undefined && <span className="xt-src">p. {p.page}{p.evidence ? ` ${p.evidence}` : ''}</span>}
                                {overwrites(company, ref) && <span className="xt-src warn">replaces {num.format(cur as number)}</span>}
                                {p.warnings.map((w) => (
                                  <span key={w} className="xt-src warn">{w}</span>
                                ))}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
