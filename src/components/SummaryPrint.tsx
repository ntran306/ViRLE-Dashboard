// D6 "Summary PDF": a button that prints ONE Letter page (Chrome: Save as PDF) with the participants, completion by
// module (V2), pre → post by module (V4), the flow chart (V26), the dashboard version (when the build defines
// __APP_VERSION__) and the date. No library: a print-only sheet rendered into <body> while printing, plus
// @media print rules that hide the app and pin the sheet to one page. The sheet uses fixed light colours (paper),
// whatever the screen theme. The charts here are compact print versions of V2 / V4 with the same numbers.
import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FlowSvg } from '../charts/flow.tsx';
import { useFlowCounts } from '../charts/useFlowCounts.ts';
import { fmtDateTime, fmtPct } from '../lib/format.ts';
import { moduleDef, type ModulesConfig, type OverviewStats } from '../model/index.ts';
import { pairedModuleMeans, type PairedModuleRow } from '../model/visuals.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { describeFilters } from '../state/url.ts';
import { Icon } from './Icon.tsx';
import dl from './Download.module.css';
import styles from './SummaryPrint.module.css';

// Module-scoped, so it never clashes with a global declaration; Vite's `define` replaces the identifier when set.
declare const __APP_VERSION__: string | undefined;
const appVersion = (): string | null => (typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? String(__APP_VERSION__) : null);

const W = 340;

function FunnelPrint({ funnel, config }: { funnel: OverviewStats['funnel']; config: ModulesConfig }) {
  const rowH = 30, labelW = 34, barW = W - labelW - 92;
  const max = Math.max(1, ...funnel.map((f) => f.started));
  return (
    <svg viewBox={`0 0 ${W} ${funnel.length * rowH + 16}`} width={W} height={funnel.length * rowH + 16} role="img" aria-label="Completion by module">
      {funnel.map((f, i) => {
        const y = i * rowH + 4;
        const pct = f.started ? (100 * f.completed) / f.started : null;
        return (
          <g key={f.module}>
            <text x={0} y={y + 15} className={styles.svgLabel}><title>{moduleDef(config, f.module)?.subtitle}</title>{f.module}</text>
            <rect x={labelW} y={y + 3} width={(barW * f.started) / max} height={16} fill="#b6d5f8" />
            <rect x={labelW} y={y + 3} width={(barW * f.completed) / max} height={16} fill="#1757ac" />
            <text x={labelW + (barW * f.started) / max + 4} y={y + 15} className={styles.svgValue}>{f.completed} / {f.started} · {fmtPct(pct)}</text>
          </g>
        );
      })}
      <text x={labelW} y={funnel.length * rowH + 12} className={styles.svgNote}>light = started, dark = completed</text>
    </svg>
  );
}

function PrePostPrint({ rows }: { rows: PairedModuleRow[] }) {
  const rowH = 30, labelW = 34, plotW = W - labelW - 78;
  const x = (p: number) => labelW + (plotW * p) / 100;
  const h = Math.max(1, rows.length) * rowH + 22;
  return (
    <svg viewBox={`0 0 ${W} ${h}`} width={W} height={h} role="img" aria-label="Pre and post score by module">
      {[0, 50, 100].map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={0} y2={h - 18} stroke="#e2e2e2" />
          <text x={x(t)} y={h - 6} textAnchor="middle" className={styles.svgNote}>{t} %</text>
        </g>
      ))}
      {rows.map((r, i) => {
        const y = i * rowH + 14;
        return (
          <g key={r.module}>
            <text x={0} y={y + 4} className={styles.svgLabel}>{r.module}</text>
            <line x1={x(r.pre.mean)} x2={x(r.post.mean)} y1={y} y2={y} stroke="#9c9c9c" strokeWidth={2} />
            <circle cx={x(r.pre.mean)} cy={y} r={5} fill="#84b9f3" />
            <circle cx={x(r.post.mean)} cy={y} r={5} fill="#1757ac" />
            <text x={labelW + plotW + 8} y={y + 4} className={styles.svgValue}>{r.deltaPts >= 0 ? '+' : '−'}{Math.abs(Math.round(r.deltaPts))} pts · n {r.pairedN}</text>
          </g>
        );
      })}
      {rows.length ? null : <text x={labelW} y={20} className={styles.svgNote}>No module has paired pre + post answers yet.</text>}
    </svg>
  );
}

function SummarySheet({ printedAt }: { printedAt: number }) {
  const a = useAnalysis();
  const all = a.all();
  const flow = useFlowCounts(a);
  const version = appVersion();
  const prepost = pairedModuleMeans(a.sessions);
  const completedAll = a.sessions.filter((s) => s.status === 'completed').length;
  const stats: [string, string][] = [
    ['Enrolled', `${flow.enrolled.participants} (${flow.enrolled.runs} runs)`],
    ['Included', `${flow.included.participants} (${flow.included.runs} runs)`],
    ['Excluded', `${flow.excludedTotal.participants} (${flow.excludedTotal.runs} runs)`],
    ['Completed all modules', `${completedAll} / ${a.sessions.length} sessions`],
  ];
  return (
    <div className={styles.sheet}>
      <header className={styles.head}>
        <div>
          <h1>ViRLE study summary</h1>
          <p>{describeFilters(a.filters)} · data as of {fmtDateTime(a.dataset.loadedAtMs)}</p>
        </div>
        <p className={styles.stamp}>
          {new Date(printedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}
          {version ? <><br />Dashboard {version}</> : null}
        </p>
      </header>
      <dl className={styles.stats}>
        {stats.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <div className={styles.pair}>
        <section><h2>How far do people get? (V2)</h2><FunnelPrint funnel={all.overview.funnel} config={a.config} /></section>
        <section><h2>Did people learn, module by module? (V4, paired sessions)</h2><PrePostPrint rows={prepost} /></section>
      </div>
      <section className={styles.flow}>
        <h2>Participant flow (V26)</h2>
        <FlowSvg flow={flow} config={a.config.studyFilter} width={600} />
      </section>
      <footer className={styles.foot}>Computed live from the study data in the dashboard; nothing typed by hand.</footer>
    </div>
  );
}

export function SummaryPdfButton() {
  const [printedAt, setPrintedAt] = useState<number | null>(null);
  useEffect(() => {
    if (printedAt === null) return;
    const done = () => setPrintedAt(null);
    window.addEventListener('afterprint', done);
    // Two frames: the sheet is in the DOM and laid out before the print dialog snapshots it.
    let id = requestAnimationFrame(() => { id = requestAnimationFrame(() => window.print()); });
    return () => { cancelAnimationFrame(id); window.removeEventListener('afterprint', done); };
  }, [printedAt]);
  return (
    <>
      <button type="button" className={dl.exportAll} onClick={() => setPrintedAt(Date.now())} title="Print a one-page summary (choose “Save as PDF” in the print dialog)">
        <Icon icon={Printer} /> Summary PDF
      </button>
      {printedAt !== null ? createPortal(<div className={styles.root} data-print-summary><SummarySheet printedAt={printedAt} /></div>, document.body) : null}
    </>
  );
}
