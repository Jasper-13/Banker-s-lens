import { useMemo, useState } from 'react';
import type { ParamOverrides } from '../credit/params';
import type { Analysis, Company } from '../engine/types';
import { downloadBlob, safeFilename } from '../io/download';
import { todayIso, type MacroState } from '../macro/indicators';
import { buildCreditMemo, EMPTY_NOTES } from '../memo/build';
import { CHART_H, CHART_W, chartDescription, layoutChart, type ChartSpec, type Prim } from '../memo/chart';
import { chartPng } from '../memo/chartpng';
import { buildDocx, type ChartImage } from '../memo/docx';
import { buildInvestmentMemo } from '../memo/investment';
import { recordVersion } from '../memo/changelog';
import { MAX_NOTE } from '../memo/sanitize';
import type { Block, MemoNotes } from '../memo/types';

interface Props {
  company: Company;
  analysis: Analysis;
  overrides: ParamOverrides;
  macro: MacroState;
  companies: Company[];
  onCompany: (fn: (c: Company) => Company) => void;
}

type Kind = 'credit' | 'investment';
type Field = { key: keyof MemoNotes; label: string; hint: string; rows: number };

const FIELDS: Record<Kind, Field[]> = {
  credit: [
    { key: 'purpose', label: 'Purpose of the facility', hint: 'What the money is for and how it will be repaid.', rows: 3 },
    { key: 'strengths', label: 'Strengths', hint: 'Your view of what supports the credit.', rows: 4 },
    { key: 'risks', label: 'Risks and mitigants', hint: 'What could go wrong and what protects the bank.', rows: 4 },
    { key: 'conditions', label: 'Conditions and covenants proposed', hint: 'Conditions precedent, covenants, reporting.', rows: 3 },
    { key: 'recommendation', label: 'Recommendation', hint: 'Approve, decline or refer, with the reason.', rows: 3 },
  ],
  investment: [
    { key: 'thesis', label: 'Investment thesis', hint: 'Why this company, in a few sentences.', rows: 4 },
    { key: 'valuationView', label: 'View on the valuation', hint: 'What you make of the DCF and how far you trust its assumptions.', rows: 4 },
    { key: 'invRisks', label: 'Key risks', hint: 'What could make the thesis wrong.', rows: 4 },
    { key: 'invRecommendation', label: 'Recommendation', hint: 'Buy, hold, avoid or watch, with the reason. Your view, not the screen.', rows: 3 },
  ],
};

function primEl(p: Prim, i: number) {
  switch (p.t) {
    case 'rect':
      return <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} fill={p.fill} />;
    case 'line':
      return <line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke={p.stroke} strokeWidth={p.width} />;
    case 'poly':
      return <polyline key={i} points={p.pts.map(([x, y]) => `${x},${y}`).join(' ')} fill="none" stroke={p.stroke} strokeWidth={p.width} strokeLinejoin="round" />;
    case 'dot':
      return <circle key={i} cx={p.x} cy={p.y} r={p.r} fill={p.fill} />;
    case 'text':
      return (
        <text key={i} x={p.x} y={p.y} fontSize={p.size} textAnchor={p.anchor} fill={p.fill} fontWeight={p.bold ? 'bold' : 'normal'} fontFamily="Calibri, Arial, Helvetica, sans-serif">
          {p.text}
        </text>
      );
  }
}

function ChartView({ spec }: { spec: ChartSpec }) {
  const prims = layoutChart(spec);
  if (prims.length === 0) return null;
  return (
    <figure className="memo-chart">
      <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} role="img" aria-label={chartDescription(spec)}>
        {prims.map(primEl)}
      </svg>
    </figure>
  );
}

function BlockView({ b }: { b: Block }) {
  switch (b.kind) {
    case 'heading':
      return b.level === 1 ? <h2 className="memo-h1">{b.text}</h2> : <h3 className="memo-h2">{b.text}</h3>;
    case 'para':
      return (
        <>
          {b.text.split(/\r?\n/).map((line, i) => (
            <p key={i} className={b.muted ? 'memo-muted' : undefined}>
              {line}
            </p>
          ))}
        </>
      );
    case 'bullets':
      return (
        <ul>
          {b.items.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      );
    case 'chart':
      return <ChartView spec={b.spec} />;
    case 'pagebreak':
      return <div className="memo-pagebreak" aria-hidden="true" />;
    case 'table':
      return (
        <>
          <table className="memo-table">
            <thead>
              <tr>
                {b.head.map((h, i) => (
                  <th key={i} className={b.align?.[i] === 'r' ? 'num' : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, ri) => (
                <tr key={ri}>
                  {b.head.map((_, ci) => (
                    <td key={ci} className={b.align?.[ci] === 'r' ? 'num' : undefined}>
                      {r[ci] ?? ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {b.note && <p className="memo-muted">{b.note}</p>}
        </>
      );
  }
}

export function MemoView({ company, analysis, overrides, macro, companies, onCompany }: Props) {
  const [kind, setKind] = useState<Kind>('credit');
  const [logNote, setLogNote] = useState('');
  const today = todayIso();
  const notes: MemoNotes = { ...EMPTY_NOTES, ...(company.memo ?? {}) };
  const doc = useMemo(
    () => (kind === 'credit' ? buildCreditMemo({ company, analysis, overrides, macro, today }) : buildInvestmentMemo({ company, analysis, overrides, macro, today, companies })),
    [kind, company, analysis, overrides, macro, companies, today],
  );
  const base = `${kind === 'credit' ? 'Credit memo' : 'Investment memo'} ${safeFilename(company.name)} ${today}`;

  const set = (key: keyof MemoNotes, value: string) => onCompany((c) => ({ ...c, memo: { ...EMPTY_NOTES, ...(c.memo ?? {}), [key]: value.slice(0, MAX_NOTE) } }));

  function record() {
    onCompany((c) => {
      const n: MemoNotes = { ...EMPTY_NOTES, ...(c.memo ?? {}) };
      return { ...c, memoLog: recordVersion(c.memoLog, c, { version: n.version, date: today, by: n.preparedBy, note: logNote }) };
    });
    setLogNote('');
  }

  function clearLog() {
    if (!window.confirm('Clear the whole change log? The recorded versions and the saved starting point are removed. Your inputs are not changed.')) return;
    onCompany((c) => {
      const next = { ...c };
      delete next.memoLog;
      return next;
    });
  }

  async function word() {
    // Each chart is painted on a canvas and embedded as a picture. If a picture cannot be made, Word gets the same figures as a table.
    const images: Record<number, ChartImage> = {};
    for (let i = 0; i < doc.blocks.length; i++) {
      const b = doc.blocks[i];
      if (b.kind !== 'chart') continue;
      try {
        const png = await chartPng(b.spec);
        if (png) images[i] = { png };
      } catch {
        /* the table is used instead */
      }
    }
    const bytes = buildDocx(doc, 'BankerLens draft. Not a credit decision.', new Date(), images);
    downloadBlob(`${base}.docx`, new Blob([bytes.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
  }

  function pdf() {
    // The browser's print dialog saves a PDF. Its title becomes the suggested file name.
    const prev = document.title;
    document.title = base;
    window.print();
    document.title = prev;
  }

  return (
    <>
      <section className="panel memo-edit">
        <h2>Memos</h2>
        <div className="btn-row" role="tablist" aria-label="Memo type">
          <button className={'btn' + (kind === 'credit' ? ' primary' : '')} role="tab" aria-selected={kind === 'credit'} onClick={() => setKind('credit')}>Credit memo</button>
          <button className={'btn' + (kind === 'investment' ? ' primary' : '')} role="tab" aria-selected={kind === 'investment'} onClick={() => setKind('investment')}>Investment memo</button>
        </div>
        <p className="muted">
          Every number in the memo comes from the same calculations as the other tabs. The words below are yours: nothing here is written by a model.{' '}
          {kind === 'credit' ? 'Facility details are read from the Credit tab, so enter them there first.' : 'The forecast drivers and discount rate are read from the Valuation tab, so enter them there first.'}
        </p>
        <label className="memo-field">
          Prepared by
          <input type="text" value={notes.preparedBy} maxLength={120} onChange={(e) => set('preparedBy', e.target.value)} />
        </label>
        <label className="memo-field">
          Reviewed by
          <span className="muted">Shown on the cover page sign-off. Leave blank to write the name in by hand.</span>
          <input type="text" value={notes.reviewedBy} maxLength={120} onChange={(e) => set('reviewedBy', e.target.value)} />
        </label>
        <label className="memo-field">
          Approved by
          <input type="text" value={notes.approvedBy} maxLength={120} onChange={(e) => set('approvedBy', e.target.value)} />
        </label>
        <label className="memo-field">
          Version
          <span className="muted">For example 1.0 draft. Shown on the cover page.</span>
          <input type="text" value={notes.version} maxLength={60} onChange={(e) => set('version', e.target.value)} />
        </label>
        {FIELDS[kind].map((f) => (
          <label key={f.key} className="memo-field">
            {f.label}
            <span className="muted">{f.hint}</span>
            <textarea rows={f.rows} value={notes[f.key]} maxLength={MAX_NOTE} onChange={(e) => set(f.key, e.target.value)} />
          </label>
        ))}
        <div className="memo-field">
          <span>Change log of inputs</span>
          <span className="muted">
            Record this version to save the inputs as they are now. The cover page then lists what changed in the inputs since the version before. {company.memoLog ? `${company.memoLog.entries.length} version${company.memoLog.entries.length === 1 ? '' : 's'} recorded.` : 'None recorded yet.'}
          </span>
          <input type="text" aria-label="Note for the change log" placeholder="What changed in this version (optional)" value={logNote} maxLength={300} onChange={(e) => setLogNote(e.target.value)} />
          <div className="btn-row">
            <button className="btn" onClick={record}>Record this version</button>
            {company.memoLog && <button className="btn" onClick={clearLog}>Clear the change log</button>}
          </div>
        </div>
        <div className="btn-row">
          <button className="btn primary" onClick={word}>Download Word (.docx)</button>
          <button className="btn" onClick={pdf}>Print or save as PDF</button>
        </div>
        <p className="muted">For the PDF, choose "Save as PDF" as the printer in the dialog that opens. The Word file opens in Word, LibreOffice and Google Docs.</p>
      </section>

      <article className="memo-sheet" aria-label="Memo preview">
        <h1 className="memo-title">{doc.title}</h1>
        <p className="memo-sub">{doc.subtitle}</p>
        {doc.blocks.map((b, i) => (
          <BlockView key={i} b={b} />
        ))}
      </article>
    </>
  );
}
