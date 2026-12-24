// `/modules/:moduleId` (PLAN.md §5, §5a.5): header KPIs, V14 paired pre → post, V15 scene funnel, V16 time per scene,
// V29 chosen scenes, V27 path view, scenes table, questions with choice bars (V9), V18 tasks, V19 metrics, V20 drop-off.
import { useRef } from 'react';
import { Link, useParams } from 'react-router';
import { ChosenScenes } from '../charts/choices.tsx';
import { DropOff, Metrics, PairedPrePost, SceneFunnel, SceneTimes, Tasks } from '../charts/module.tsx';
import { PathSankey } from '../charts/paths.tsx';
import { ChoiceBreakdown } from '../charts/questions.tsx';
import { CsvButton } from '../components/CsvButton.tsx';
import { DataTable, type Column } from '../components/DataTable.tsx';
import { RowsIn } from '../components/RowsIn.tsx';
import { Switcher } from '../components/Switcher.tsx';
import { useSwapIn } from '../components/useTableMotion.ts';
import { ExportMenu } from '../components/ExportMenu.tsx';
import ui from '../components/ui.module.css';
import { clip, fmtGain, fmtPct, fmtPts, fmtSecAsMin, phaseTag } from '../lib/format.ts';
import { tableCsv, type CsvColumn } from '../export/tableCsv.ts';
import { moduleDef, STUDY_MODULES, type ModuleId, type QuestionSummary, type SceneSummary } from '../model/index.ts';
import type { PathScope } from '../model/paths.ts';
import { questionLabel } from '../model/visuals.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { FEW, TERMS } from '../lib/terms.ts';
import { describeFilters, useLinkTo } from '../state/url.ts';
import styles from './ModulePage.module.css';

/** The question list as CSV: one row per question, as listed. */
const QUESTION_CSV: CsvColumn<QuestionSummary>[] = [
  { key: 'id', label: 'Question id', value: (q) => q.questionId },
  { key: 'text', label: 'Question', value: (q) => q.questionText ?? '' },
  { key: 'phase', label: 'Phase', value: (q) => q.phase },
  { key: 'graded', label: 'Graded', csv: (q) => q.graded },
  { key: 'pct', label: '% correct', value: (q) => q.correctPct, num: true },
  { key: 'n', label: 'n', value: (q) => q.n, num: true },
  { key: 'attempts', label: 'Mean attempts', value: (q) => q.meanAttempts, num: true },
];

export function ModulePage() {
  const { moduleId = '' } = useParams();
  const a = useAnalysis();
  const to = useLinkTo();
  const module = (STUDY_MODULES as readonly string[]).includes(moduleId) ? (moduleId as ModuleId) : null;
  // Another module: the switcher and the page header stay; only the content below fades in (120 ms).
  const content = useRef<HTMLDivElement>(null);
  useSwapIn(content, moduleId);
  const tabs = (
    <Switcher
      label="Modules" active={module}
      choices={STUDY_MODULES.map((m) => ({
        key: m, to: to(`/modules/${m}`),
        label: <><span className={ui.modDot} style={{ background: `var(--mod-${m})`, margin: 0 }} />{m} {moduleDef(a.config, m)?.subtitle}</>,
      }))}
    />
  );
  if (!module) {
    return <main className={ui.page}>{tabs}<div className={ui.notice} role="alert">Unknown module “{moduleId}”.</div></main>;
  }

  const s = a.all().modules.find((m) => m.module === module);
  if (!s) return null;
  const def = moduleDef(a.config, module);
  const smallN = a.config.smallN;
  const sub = `${module} · ${describeFilters(a.filters)}`;
  const stat = (label: string, value: string, n?: number, def?: string, foot?: string) => (
    <div className={ui.stat} title={[def, n !== undefined && n < smallN ? FEW : null].filter(Boolean).join('\n') || undefined}>
      <div className={ui.statLabel}>{label}{n !== undefined ? ` · n ${n}` : ''}</div>
      <div className={`${ui.statValue} ${n !== undefined && n < smallN ? ui.smallN : ''}`}>{value}</div>
      {foot ? <div className={ui.kpiFoot}>{foot}</div> : null}
    </div>
  );

  const sceneCols: Column<SceneSummary>[] = [
    { key: 'scene', label: 'Scene', value: (r) => r.scene, render: (r) => <Link to={to('/sessions', { module, scene: r.scene })} className={ui.textLink}>{r.scene}</Link> },
    { key: 'kind', label: 'Kind', value: (r) => (r.required ? 'required' : r.optional ? 'optional' : r.recordOnly ? 'record only' : 'not in config') },
    { key: 'sessions', label: 'Sessions', value: (r) => r.sessions, num: true, small: (r) => r.sessions < smallN },
    { key: 'visits', label: 'Visits', value: (r) => r.visits, num: true },
    { key: 'completion', label: 'Completed', value: (r) => r.completionPct, bar: (r) => r.completionPct, render: (r) => `${fmtPct(r.completionPct)} (${r.completedSessions})`, num: true, small: (r) => r.sessions < smallN },
    { key: 'median', label: 'Median time', value: (r) => r.durationSec?.median, render: (r) => fmtSecAsMin(r.durationSec?.median), num: true },
    { key: 'replay', label: 'Replayed', value: (r) => r.replaySessionsPct, render: (r) => fmtPct(r.replaySessionsPct), num: true },
    // How a scene was entered (next scene, menu, debug jump) is developer information: only with Show dev trials on.
    ...(!a.filters.dev ? [] : [{ key: 'entry', label: 'Entry types', csv: (r) => Object.entries(r.entryCounts).map(([k, n]) => `${k} ${n}`).join('; '), render: (r) => Object.entries(r.entryCounts).map(([k, n]) => `${k.replace(/_/g, ' ')} ${n}`).join(' · ') || '–' } satisfies Column<SceneSummary>]),
  ];

  return (
    <main className={ui.page}>
      <div className={ui.pageHead}>
        <h1>How are participants doing in {module}?</h1>
        {tabs}
        <span className={ui.meta}>
          <span className={ui.modDot} style={{ background: `var(--mod-${module})` }} />{def?.subtitle ?? ''} · {describeFilters(a.filters)}
        </span>
        <ExportMenu />
      </div>
      <div ref={content}>
      <div className={ui.stats}>
        {stat('Started', String(s.started))}
        {stat('Completed', `${s.completed} · ${fmtPct(s.completionPct)}`, s.started)}
        {stat('Median active time', fmtSecAsMin(s.activeSec?.median), s.activeSec?.n ?? 0)}
        {/* B6: mean pre, mean post and Δ over the paired set P. Gain leaves out pre = 100 %, so it shows its own n. */}
        {stat('Mean pre', fmtPct(s.prePct?.mean), s.pairedN, TERMS.paired.def)}
        {stat('Mean post', fmtPct(s.postPct?.mean), s.pairedN, TERMS.paired.def)}
        {stat(TERMS.improvement.label, fmtPts(s.meanDeltaPct), s.pairedN, TERMS.improvement.def)}
        {stat(TERMS.gain.label, fmtGain(s.meanGain), s.gainN, TERMS.gain.def, s.gainLeftOut ? `${s.gainLeftOut} left out (100 % pre)` : undefined)}
        {stat('Sessions with a replay', fmtPct(s.replaySessionsPct), s.started)}
        {stat('Quit here', String(s.dropOff.reduce((t, d) => t + d.n, 0)), undefined, 'Sessions that ended in this module before completing it.')}
        {s.movedOn ? stat('Moved on', String(s.movedOn), undefined, 'Sessions that left this module unfinished and went on to another module. Not counted as quitting.') : null}
      </div>

      <div className={ui.grid}>
        {s.started ? <ChosenScenes modules={[module]} subtitle={sub} /> : null}
        {s.pairedN > 0 ? <PairedPrePost sessions={a.sessions} module={module} subtitle={sub} smallN={smallN} /> : null}
        <SceneFunnel sessions={a.sessions} module={module} config={a.config} subtitle={sub} smallN={smallN} />
        {s.started ? <PathSankey scope={module as PathScope} subtitle={sub} /> : null}
        <SceneTimes sessions={a.sessions} module={module} config={a.config} subtitle={sub} smallN={smallN} />
        {s.tasks.length ? <Tasks sessions={a.sessions} module={module} subtitle={sub} smallN={smallN} /> : null}
        {s.dropOff.length ? <DropOff summary={s} module={module} subtitle={sub} smallN={smallN} /> : null}
        <Metrics summary={s} sessions={a.sessions} module={module} smallN={smallN} subtitle={sub} />
      </div>

      <h2 className={ui.sectionTitle}>Scenes</h2>
      <DataTable columns={sceneCols} rows={s.scenes} rowKey={(r) => r.scene} caption="Scenes" download={{ id: 'scenes', title: 'Scenes' }} />

      <h2 className={ui.sectionTitle}>Questions</h2>
      {s.questions.length === 0 ? <p className={ui.meta}>No answers in this module for the current filters.</p> : (
        <>
        <CsvButton id="questions" title="Questions" rows={s.questions.length} csv={() => tableCsv(QUESTION_CSV, s.questions)} />
        <RowsIn className={styles.questions}>
          <div className={`${styles.qRow} ${styles.qHead}`}>
            <span>Question</span><span>Phase</span><span className={ui.num}>% correct</span><span className={ui.num}>n</span><span className={ui.num}>Mean attempts</span><span />
          </div>
          {s.questions.map((q) => (
            <details key={q.questionId} data-row={q.questionId} className={styles.q}>
              <summary className={styles.qRow}>
                <span title={q.questionId}>{clip(questionLabel(q), 90)}</span>
                <span className={ui.tag}>{phaseTag(q.phase)}</span>
                <span className={`${ui.num} ${q.n < smallN ? ui.smallN : ''}`}>
                  {q.graded && q.correctPct !== null ? (
                    <span className={ui.barCell}>
                      <span className={ui.meter} aria-hidden="true"><span data-bar className={ui.meterFill} style={{ width: `${q.correctPct}%` }} /></span>
                      {fmtPct(q.correctPct)}
                    </span>
                  ) : 'ungraded'}
                </span>
                <span className={`${ui.num} ${q.n < smallN ? ui.smallN : ''}`}>{q.n}</span>
                <span className={ui.num}>{q.meanAttempts.toFixed(2)}</span>
                <Link to={to('/sessions', { question: q.questionId })} className={ui.textLink}>sessions</Link>
              </summary>
              <div className={styles.qBody}><ChoiceBreakdown question={q} smallN={smallN} compact /></div>
            </details>
          ))}
        </RowsIn>
        </>
      )}

      {s.tasks.length ? (
        <>
          <h2 className={ui.sectionTitle}>Tasks</h2>
          <DataTable
            rows={s.tasks} rowKey={(r) => r.taskId} caption="Tasks" download={{ id: 'tasks', title: 'Tasks' }}
            columns={[
              { key: 'task', label: 'Task', value: (r) => r.taskId, render: (r) => <Link to={to('/sessions', { module, task: r.taskId })} className={ui.textLink}>{r.taskId}</Link> },
              { key: 'n', label: 'n', value: (r) => r.n, num: true, small: (r) => r.n < smallN },
              { key: 'success', label: 'Success', value: (r) => r.successPct, bar: (r) => r.successPct, render: (r) => fmtPct(r.successPct), num: true },
              { key: 'median', label: 'Median time', value: (r) => r.durationSec?.median, render: (r) => fmtSecAsMin(r.durationSec?.median), num: true },
            ]}
          />
        </>
      ) : null}
      </div>
    </main>
  );
}
