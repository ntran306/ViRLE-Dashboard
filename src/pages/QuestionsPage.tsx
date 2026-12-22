// `/questions` (PLAN.md §5, §5a.4 v1): V8 accuracy, V9 choice breakdown of the picked question, V10 pre vs post pairs,
// and choice counts for ungraded questions. Page filters (module, phase) are page-local URL params.
import { useMemo, useRef } from 'react';
import { ChoiceBreakdown, PairSlope, QuestionAccuracy } from '../charts/questions.tsx';
import { QuestionQuality } from '../charts/quality.tsx';
import { RowsIn } from '../components/RowsIn.tsx';
import { Switcher } from '../components/Switcher.tsx';
import { useSwapIn } from '../components/useTableMotion.ts';
import ui from '../components/ui.module.css';
import { clip, phaseTag } from '../lib/format.ts';
import { moduleDef, pairQuestions, STUDY_MODULES, type ModuleId, type Phase } from '../model/index.ts';
import { questionLabel } from '../model/visuals.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { describeFilters, useParam } from '../state/url.ts';
import styles from './ModulePage.module.css';

const PHASES: Phase[] = ['pre', 'in_module', 'post'];

export function QuestionsPage() {
  const a = useAnalysis();
  const all = a.all();
  const [qm, setQm] = useParam('qm');
  const [qp, setQp] = useParam('qp');
  const [order, setOrder] = useParam('order');
  const [qid, setQid] = useParam('qid');
  const module = (STUDY_MODULES as readonly string[]).includes(qm ?? '') ? (qm as ModuleId) : null;
  const phase = (PHASES as string[]).includes(qp ?? '') ? (qp as Phase) : null;
  const smallN = a.config.smallN;
  // Another module or phase: the switcher and the header stay; only the content below fades in (120 ms).
  const content = useRef<HTMLDivElement>(null);
  useSwapIn(content, `${module ?? ''}|${phase ?? ''}`);

  const questions = useMemo(
    () => all.questions.filter((q) => (!module || q.module === module) && (!phase || q.phase === phase)),
    [all.questions, module, phase],
  );
  const pairs = useMemo(() => all.pairs.filter((p) => !module || p.module === module), [all.pairs, module]);
  const unpaired = useMemo(
    () => pairQuestions(all.questions.map((q) => ({ questionId: q.questionId, module: q.module, phase: q.phase })), a.config)
      .unpaired.filter((q) => !module || q.module === module).map((q) => q.questionId),
    [all.questions, a.config, module],
  );
  const selected = questions.find((q) => q.questionId === qid) ?? null;
  const ungraded = questions.filter((q) => !q.graded);
  const sub = [describeFilters(a.filters), module ?? 'all modules', phase ? phaseTag(phase) : null].filter(Boolean).join(' · ');

  return (
    <main className={ui.page}>
      <div className={ui.pageHead}>
        <h1>Which questions do people get wrong, and do they improve?</h1>
        {/* The same module switcher as the Modules page, with "All modules" first. */}
        <Switcher
          label="Module" active={module ?? ''} onPick={(k) => setQm(k || null)}
          choices={[
            { key: '', label: 'All modules' },
            ...STUDY_MODULES.map((m) => ({
              key: m,
              label: <><span className={ui.modDot} style={{ background: `var(--mod-${m})`, margin: 0 }} />{m} {moduleDef(a.config, m)?.subtitle}</>,
            })),
          ]}
        />
        <label className={ui.meta}>Phase{' '}
          <select className={ui.select} value={phase ?? ''} onChange={(e) => setQp(e.target.value || null)}>
            <option value="">All</option>
            {PHASES.map((p) => <option key={p} value={p}>{phaseTag(p)}</option>)}
          </select>
        </label>
        <span className={ui.meta}>{questions.length} questions · {describeFilters(a.filters)}</span>
      </div>

      <div ref={content}>
      <div className={ui.grid}>
        <QuestionAccuracy
          questions={questions} smallN={smallN} subtitle={sub}
          order={order === 'all' ? 'all' : 'group'} onOrder={(o) => setOrder(o === 'all' ? 'all' : null)}
          selected={selected?.questionId ?? null} onSelect={(id) => setQid(id)}
        />
        {selected ? (
          <ChoiceBreakdown question={selected} smallN={smallN} subtitle={describeFilters(a.filters)} />
        ) : (
          <section className={`${ui.card} ${ui.wide}`}>
            <h2 className={ui.cardTitle}>What do people pick instead?</h2>
            <p className={ui.meta}>Click a bar above to see that question's choice breakdown.</p>
          </section>
        )}
        {phase !== 'in_module' ? (
          <PairSlope pairs={pairs} questions={all.questions} unpaired={unpaired} smallN={smallN} subtitle={[describeFilters(a.filters), module ?? 'all modules'].join(' · ')} />
        ) : null}
      </div>

      <h2 className={ui.sectionTitle}>Which questions work? (accuracy, discrimination, top wrong answer)</h2>
      <QuestionQuality
        questions={questions} items={all.items} config={a.config}
        onSelect={(id) => { setQid(id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
      />

      {ungraded.length ? (
        <>
          <h2 className={ui.sectionTitle}>Ungraded questions (choice counts only)</h2>
          <RowsIn className={styles.questions}>
            {ungraded.map((q) => (
              <details key={q.questionId} data-row={q.questionId} className={styles.q}>
                <summary className={styles.qRow}>
                  <span title={q.questionId}>{clip(questionLabel(q), 90)}</span>
                  <span className={ui.tag}>{phaseTag(q.phase)}</span>
                  <span>{q.module}</span>
                  <span className={`${ui.num} ${q.n < smallN ? ui.smallN : ''}`}>{q.n}</span>
                  <span className={ui.num}>{q.choices.length} choices</span>
                  <span />
                </summary>
                <div className={styles.qBody}><ChoiceBreakdown question={q} smallN={smallN} compact /></div>
              </details>
            ))}
          </RowsIn>
        </>
      ) : null}
      </div>
    </main>
  );
}
