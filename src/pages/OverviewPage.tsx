// `/` Overview (PLAN.md §5, §5a.3): KPI strip, module funnel, pre → post by module, sessions per day, V27 module path,
// module table, session matrix. Header actions: Export all, Analysis export (B9), Freeze dataset (C5), Publish summary
// for viewers (D5).
import { Link } from 'react-router';
import { FlowChart } from '../charts/flow.tsx';
import { PathSankey } from '../charts/paths.tsx';
import { KpiStrip, ModuleFunnel, PrePostByModule, SessionMatrix, SessionsPerDay } from '../charts/overview.tsx';
import { AnalysisExportButton, FreezeDataset } from '../components/AnalysisExport.tsx';
import { DataChecks } from '../components/DataChecks.tsx';
import { PublishSummary } from '../components/PublishSummary.tsx';
import { ExportAllButton, ExportScope } from '../components/ExportAll.tsx';
import { DataTable, type Column } from '../components/DataTable.tsx';
import { SummaryPdfButton } from '../components/SummaryPrint.tsx';
import ui from '../components/ui.module.css';
import { fmtGain, fmtPct, fmtPts, fmtSecAsMin } from '../lib/format.ts';
import { TERMS } from '../lib/terms.ts';
import { moduleDef, type ModuleSummary } from '../model/index.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { describeFilters, useLinkTo } from '../state/url.ts';

export function OverviewPage() {
  const a = useAnalysis();
  const all = a.all();
  const to = useLinkTo();
  const sub = describeFilters(a.filters);
  const smallN = a.config.smallN;

  const columns: Column<ModuleSummary>[] = [
    {
      key: 'module', label: 'Module', value: (r) => r.module,
      render: (r) => (
        <Link to={to(`/modules/${r.module}`)} className={ui.textLink}>
          <span className={ui.modDot} style={{ background: `var(--mod-${r.module})` }} />{r.module} {moduleDef(a.config, r.module)?.subtitle}
        </Link>
      ),
    },
    { key: 'started', label: 'Started', value: (r) => r.started, num: true, small: (r) => r.started < smallN },
    { key: 'completion', label: 'Completion', value: (r) => r.completionPct, bar: (r) => r.completionPct, render: (r) => fmtPct(r.completionPct), num: true, small: (r) => r.started < smallN },
    { key: 'active', label: 'Median active time', value: (r) => r.activeSec?.median, render: (r) => fmtSecAsMin(r.activeSec?.median), num: true, small: (r) => (r.activeSec?.n ?? 0) < smallN },
    { key: 'pre', label: 'Mean pre', value: (r) => r.prePct?.mean, render: (r) => fmtPct(r.prePct?.mean), num: true, small: (r) => (r.prePct?.n ?? 0) < smallN },
    { key: 'post', label: 'Mean post', value: (r) => r.postPct?.mean, render: (r) => fmtPct(r.postPct?.mean), num: true, small: (r) => (r.postPct?.n ?? 0) < smallN },
    { key: 'paired', label: TERMS.paired.label, title: TERMS.paired.def, value: (r) => r.pairedN, num: true, small: (r) => r.pairedN < smallN },
    { key: 'delta', label: TERMS.improvement.label, title: TERMS.improvement.def, value: (r) => r.meanDeltaPct, render: (r) => fmtPts(r.meanDeltaPct), num: true, small: (r) => r.pairedN < smallN },
    {
      key: 'gain', label: TERMS.gain.label, title: TERMS.gain.def, value: (r) => r.meanGain, num: true, small: (r) => r.gainN < smallN,
      csv: (r) => r.meanGain,
      render: (r) => <span title={r.gainLeftOut ? `${r.gainLeftOut} left out (100 % pre)` : undefined}>{fmtGain(r.meanGain)} <span className={ui.meta}>n {r.gainN}</span></span>,
    },
  ];

  return (
    <ExportScope>
    <main className={ui.page}>
      <div className={ui.pageHead}>
        <h1>How is the study going?</h1>
        <span className={ui.meta}>{sub} · {a.sessions.length} sessions</span>
        <ExportAllButton pageTitle="Overview" />
        <AnalysisExportButton />
        <FreezeDataset />
        <PublishSummary />
        <SummaryPdfButton />
      </div>
      <KpiStrip sessions={a.sessions} smallN={smallN} />
      <DataChecks />
      <div className={ui.grid}>
        <ModuleFunnel funnel={all.overview.funnel} config={a.config} subtitle={sub} smallN={smallN} />
        <PrePostByModule sessions={a.sessions} config={a.config} subtitle={sub} smallN={smallN} />
        <SessionsPerDay sessions={a.sessions} subtitle={sub} />
        <PathSankey scope="modules" subtitle={sub} />
        <FlowChart subtitle={sub} />
      </div>
      <h2 className={ui.sectionTitle}>How does each module compare?</h2>
      <div className={ui.stack}>
        <DataTable columns={columns} rows={all.modules} rowKey={(r) => r.module} caption="Per-module summary" sortable={false} download={{ id: 'modules', title: 'How does each module compare?' }} />
      </div>
      <div className={ui.grid}>
        <SessionMatrix sessions={a.sessions} subtitle={sub} />
      </div>
    </main>
    </ExportScope>
  );
}
