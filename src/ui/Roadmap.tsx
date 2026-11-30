import { ROADMAP, type PhaseStatus } from '../roadmap';

const LABEL: Record<PhaseStatus, string> = { done: 'Done', next: 'Up next', planned: 'Planned' };

export function Roadmap() {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Build roadmap</h2>
          <p className="sub">BankerLens is built one phase at a time. Each phase is tested before the next starts. Full notes for handing over to another assistant are in docs/HANDOFF.md.</p>
        </div>
      </div>
      <ol className="phases">
        {ROADMAP.map((p) => (
          <li key={p.id} className={`phase ${p.status}`}>
            <div className="phase-head">
              <span className="phase-no">Phase {p.id}</span>
              <strong>{p.title}</strong>
              <span className={`pill ${p.status}`}>{LABEL[p.status]}</span>
            </div>
            <ul>
              {p.items.map((it) => (
                <li key={it}>{it}</li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <p className="sub">
        Where your data lives: Phase 1 saves everything in this browser only. It is not shared between devices or browsers, so use Backup in the sidebar regularly.
      </p>
    </section>
  );
}
