// Path chart of one session (V28): a row per module, its steps left to right, what was picked at each choice and how
// often each scene was played. Plain HTML, so labels wrap, narrow screens stack, and the PNG export (snapshot.ts) can
// redraw it. Selecting a visited box opens its tries under the chart.
import { ArrowRight, Check, CornerDownRight, ExternalLink, LogOut, Play, RotateCcw, X, type LucideIcon } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChartCard, Swatch } from '../components/ChartCard.tsx';
import type { Column } from '../components/DataTable.tsx';
import { useHoverTip } from '../components/HoverTip.tsx';
import { Icon } from '../components/Icon.tsx';
import { RESULT_ICON } from '../components/stateIcons.ts';
import ui from '../components/ui.module.css';
import { fmtSecAsMin } from '../lib/format.ts';
import { fadeIn } from '../lib/motion.ts';
import { moduleDef, moduleLabel, STUDY_MODULES, type ModulesConfig, type Session } from '../model/index.ts';
import {
  choicesOf, OPENED_LABEL, OUTCOME_LABEL, sessionPath, type PathOption, type PathStep, type QuestionMark, type SceneTry, type StepState,
} from '../model/sessionPath.ts';
import styles from './sessionPath.module.css';

const STATE: Record<StepState, { icon: LucideIcon | null; word: string; cls: string }> = {
  done: { icon: Check, word: 'finished', cls: styles.done },
  left: { icon: LogOut, word: 'left before finishing', cls: styles.left },
  running: { icon: Play, word: 'playing now', cls: styles.running },
  not_visited: { icon: null, word: 'not visited', cls: styles.notVisited },
  not_recorded: { icon: null, word: 'not recorded in this app version', cls: styles.notRecorded },
};
const MARK: Record<QuestionMark['result'], { icon: LucideIcon; word: string; cls: string }> = {
  first: { icon: RESULT_ICON.correct, word: 'right first time', cls: styles.markFirst },
  later: { icon: RotateCcw, word: 'right after a retry', cls: styles.markLater },
  wrong: { icon: RESULT_ICON.wrong, word: 'not answered right', cls: styles.markWrong },
};

/** What one clickable box stands for: a whole step, or one option of a choice. */
interface Box { key: string; name: string; state: StepState; tries: SceneTry[]; marks: QuestionMark[]; quiet: boolean }

const minutes = (tries: readonly SceneTry[]): number | null =>
  tries.some((t) => t.durationSec !== null) ? tries.reduce((n, t) => n + (t.durationSec ?? 0), 0) : null;
/** "#5–7", "#19, 20". */
function visitNumbers(tries: readonly SceneTry[]): string {
  const runs: [number, number][] = [];
  for (const { seq } of tries) { const last = runs.at(-1); if (last && seq === last[1] + 1) last[1] = seq; else runs.push([seq, seq]); }
  return `#${runs.map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a}–${b}`)).join(', ')}`;
}
/** How often the step was played: the most tries any of its scenes had. */
const timesPlayed = (tries: readonly SceneTry[]): number => {
  const n = new Map<string, number>();
  for (const t of tries) n.set(t.scene, (n.get(t.scene) ?? 0) + 1);
  return Math.max(0, ...n.values());
};
const answersIn = (tries: readonly SceneTry[]): number => tries.reduce((n, t) => n + t.answers.length, 0);

/** The older M4 scenes never recorded "finished", so a visit with answers there is not shown as a problem. */
const isQuiet = (step: PathStep, old: boolean, state: StepState, tries: readonly SceneTry[]): boolean =>
  old && step.module === 'M4' && state === 'left' && answersIn(tries) > 0;
const boxWord = (b: Box): string => (b.quiet ? `left after ${answersIn(b.tries)} answers` : STATE[b.state].word);

function boxTip(b: Box, step: PathStep): string {
  const lines = [`${step.module} · ${b.name}: ${boxWord(b)}`];
  if (b.tries.length) {
    const times = timesPlayed(b.tries);
    lines.push(`${fmtSecAsMin(minutes(b.tries))} · visit ${visitNumbers(b.tries)}${times > 1 ? ` · ${times} tries` : ''}`);
    if (b.tries.some((t) => t.opened === 'scenes_list')) lines.push('opened from the Scenes list');
  }
  for (const m of b.marks) lines.push(`${m.label}: ${MARK[m.result].word}`);
  if (step.recordedPick) lines.push(`recorded pick: ${step.recordedPick}`);
  return lines.join('\n');
}

export function SessionPathChart({ session, config, onPick }: { session: Session; config: ModulesConfig; onPick: (seq: number) => void }) {
  const path = useMemo(() => sessionPath(session, config), [session, config]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const { bind } = useHoverTip();
  const panelId = useId();
  const old = path.steps.some((s) => s.def.id === 'social');
  const picks = choicesOf(path);

  const boxOf = (step: PathStep, option?: PathOption): Box => {
    const tries = (option ? option.tries : step.options.flatMap((o) => o.tries)).toSorted((a, b) => a.seq - b.seq);
    const state = option?.state ?? step.state;
    return {
      key: `${step.module}/${step.def.id}/${option?.scene ?? ''}`, name: option ? `${step.def.label}, ${option.label}` : step.def.label,
      state, tries, marks: option ? [] : step.marks, quiet: isQuiet(step, old, state, tries),
    };
  };
  const boxes = new Map<string, { box: Box; step: PathStep }>();
  for (const step of path.steps) {
    // A choice with one option on offer (the M3 task today) reads as a plain step.
    const list = step.def.kind === 'choice' && step.options.length > 1 ? step.options.map((o) => boxOf(step, o)) : [boxOf(step)];
    for (const box of list) boxes.set(box.key, { box, step });
  }
  const selected = openKey ? boxes.get(openKey) : undefined;

  const face = (box: Box, step: PathStep, label: string, compact = false) => {
    const st = STATE[box.state];
    const times = timesPlayed(box.tries);
    const tip = boxTip(box, step);
    const cls = `${styles.box} ${compact ? styles.compact : ''} ${box.quiet ? styles.quiet : st.cls}`;
    const inside = (
      <>
        <span className={styles.name}>
          {st.icon ? <Icon icon={st.icon} size={14} className={styles.stateIcon} /> : null}
          <span>{label}</span>
          {times > 1 ? <span className={styles.times}>×{times}</span> : null}
          {box.tries.some((t) => t.opened === 'scenes_list') ? <Icon icon={CornerDownRight} size={14} className={styles.jump} /> : null}
        </span>
        {box.tries.length ? (
          <span className={styles.facts}><span>{fmtSecAsMin(minutes(box.tries))}</span><span>{visitNumbers(box.tries)}</span></span>
        ) : compact ? null : <span className={styles.facts}>{box.state === 'not_recorded' ? 'not recorded' : 'not visited'}</span>}
        {box.marks.length ? (
          <span className={styles.marks}>
            {box.marks.map((m) => <Icon key={m.questionId} icon={MARK[m.result].icon} size={14} className={MARK[m.result].cls} />)}
          </span>
        ) : null}
      </>
    );
    return box.tries.length ? (
      <button
        key={box.key} type="button" className={cls} aria-label={tip} aria-expanded={openKey === box.key} aria-controls={openKey === box.key ? panelId : undefined}
        onClick={() => setOpenKey(openKey === box.key ? null : box.key)} {...bind(tip)}
      >{inside}</button>
    ) : <div key={box.key} role="img" className={cls} aria-label={tip} {...bind(tip)}>{inside}</div>;
  };

  interface Row { step: PathStep; option: PathOption; t: SceneTry }
  const rows: Row[] = path.steps.flatMap((step) => step.options.flatMap((option) => option.tries.map((t) => ({ step, option, t })))).sort((a, b) => a.t.seq - b.t.seq);
  const columns: Column<Row>[] = [
    { key: 'seq', label: '#', value: (r) => r.t.seq, num: true },
    { key: 'module', label: 'Module', value: (r) => r.step.module },
    { key: 'step', label: 'Step', value: (r) => r.step.def.label },
    { key: 'option', label: 'Option', value: (r) => (r.step.def.kind === 'scene' ? '' : r.option.label) },
    { key: 'try', label: 'Try', value: (r) => r.t.tryNo, num: true },
    { key: 'opened', label: 'Opened by', value: (r) => OPENED_LABEL[r.t.opened] },
    { key: 'ended', label: 'Ended', value: (r) => OUTCOME_LABEL[r.t.outcome] },
    { key: 'minutes', label: 'Minutes', value: (r) => (r.t.durationSec === null ? null : Math.round(r.t.durationSec / 6) / 10), render: (r) => fmtSecAsMin(r.t.durationSec), num: true },
    { key: 'right', label: 'Right first time', value: (r) => (r.t.graded ? r.t.right : null), num: true },
    { key: 'graded', label: 'Graded questions', value: (r) => r.t.graded, num: true },
    { key: 'retried', label: 'Questions retried', value: (r) => r.t.questionsRetried, num: true },
    { key: 'wrong', label: 'Wrong tries', value: (r) => r.t.wrongTries, num: true },
    { key: 'tasks', label: 'Tasks done', value: (r) => r.t.tasksDone, num: true },
    { key: 'mistakes', label: 'Mistakes on tasks', value: (r) => r.t.taskErrors, num: true },
  ];
  const subtitle = [
    session.participantId, picks.m1 && `trade: ${picks.m1}`, picks.m3 && `robot task: ${picks.m3}`, picks.m4 && `scenario: ${picks.m4}`,
    path.repeats ? `${path.repeats} repeat ${path.repeats === 1 ? 'visit' : 'visits'}` : 'no repeats',
  ].filter(Boolean).join(' · ');

  return (
    <>
      <ChartCard
        id="V28" wide title="Which path did they take?" subtitle={subtitle} n={rows.length} nUnit="scene visit"
        table={{ columns, rows, rowKey: (r) => r.t.sceneVisitId }}
        legend={<>
          <Swatch color="var(--state-done-fill)" icon={Check} label="finished" />
          <Swatch color="var(--state-left-fill)" icon={LogOut} label="left before finishing" />
          <span className={ui.withIcon}><Icon icon={CornerDownRight} size={14} />opened from the Scenes list</span>
          <span>×2 = two tries · #4 = fourth scene visited</span>
          {Object.values(MARK).map((m) => <span key={m.word} className={ui.withIcon}><Icon icon={m.icon} size={14} className={m.cls} />{m.word}</span>)}
        </>}
      >
        <div className={styles.path}>
          {STUDY_MODULES.map((m) => {
            const steps = path.steps.filter((s) => s.module === m);
            if (!steps.length) return null;
            return (
              <div key={m} className={styles.module} role="group" aria-label={moduleLabel(config, m)} style={{ borderLeftColor: `var(--mod-${m})` }}>
                <div className={styles.moduleName}><strong>{m}</strong><span>{moduleDef(config, m)?.subtitle}{m === 'M4' && old && steps.some((s) => s.state !== 'not_visited') ? ' (older version)' : ''}</span></div>
                <div className={styles.steps}>
                  {steps.map((step, i) => {
                    const choice = step.def.kind === 'choice' && step.options.length > 1;
                    return (
                      <div key={step.def.id} className={styles.step}>
                        {i ? <Icon icon={ArrowRight} size={14} className={styles.arrow} /> : <span className={styles.arrow} />}
                        {choice ? (
                          <div className={styles.choice}>
                            <span className={styles.choiceName}>{step.def.label}{step.recordedPick ? ` (recorded: ${step.recordedPick})` : ''}</span>
                            {step.options.map((o) => face(boxOf(step, o), step, o.label, true))}
                          </div>
                        ) : face(boxOf(step), step, step.def.label)}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </ChartCard>
      {selected ? <TriesPanel key={selected.box.key} id={panelId} box={selected.box} step={selected.step} onClose={() => setOpenKey(null)} onPick={onPick} /> : null}
    </>
  );
}

const RESULT_TEXT = (a: SceneTry['answers'][number]): string => {
  if (!a.complete) return 'some tries were not kept';
  const at = a.picks.findIndex((p) => p.correct);
  return at < 0 ? 'not answered right' : `right on pick ${at + 1}`;
};

/** One column per try, oldest first, and the questions whose answer changed. */
function TriesPanel({ id, box, step, onClose, onPick }: { id: string; box: Box; step: PathStep; onClose: () => void; onPick: (seq: number) => void }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => fadeIn(ref.current), []);
  const several = step.def.kind === 'questions';
  const label = (t: SceneTry): string => `${several ? `Q${step.def.scenes.indexOf(t.scene) + 1}, try` : 'Try'} ${t.tryNo}`;
  const facts: [string, (t: SceneTry) => string][] = [
    ['Opened by', (t) => OPENED_LABEL[t.opened]],
    ['Ended', (t) => (isQuietTry(box, t) ? `left after ${t.answers.length} answers` : OUTCOME_LABEL[t.outcome])],
    ['Time', (t) => fmtSecAsMin(t.durationSec)],
  ];
  if (box.tries.some((t) => t.tryNo > 1)) facts.push(['Kind of repeat', (t) => (t.repeat === 'first' ? '–' : t.repeat === 'played_again' ? 'played again after finishing' : 'went back, not finished before')]);
  if (box.tries.some((t) => t.graded)) {
    facts.push(['Right first time', (t) => (t.graded ? `${t.right} of ${t.graded}` : 'no answers')]);
    facts.push(['Questions retried', (t) => (!t.questionsRetried ? '0' : t.wrongTries === null ? `${t.questionsRetried} (detail not kept)` : `${t.questionsRetried} (${t.wrongTries} wrong ${t.wrongTries === 1 ? 'try' : 'tries'})`)]);
  }
  if (box.tries.some((t) => t.tasksDone || t.taskErrors !== null)) {
    facts.push(['Tasks done', (t) => String(t.tasksDone)]);
    facts.push(['Mistakes on tasks', (t) => (t.taskErrors === null ? 'not measured' : String(t.taskErrors))]);
  }
  const changed = box.tries.flatMap((t) => t.answers.filter((a) => a.graded && (a.picks.length > 1 || !a.complete)).map((a) => ({ t, a })));
  return (
    <section ref={ref} id={id} className={styles.panel} aria-label={`Tries of ${step.module} ${box.name}`}>
      <header>
        <h3 className={ui.cardTitle}>{step.module} · {box.name}: {box.tries.length} {box.tries.length === 1 ? 'visit' : 'visits'}</h3>
        <button type="button" className={ui.viewToggle} onClick={onClose} aria-label="Close tries" title="Close"><Icon icon={X} /></button>
      </header>
      <div className={`${ui.tableWrap} ${styles.tries}`}>
        <table className={ui.table}>
          <thead><tr><th aria-label="Fact" />{box.tries.map((t) => <th key={t.sceneVisitId} scope="col">{label(t)}</th>)}</tr></thead>
          <tbody>
            {facts.map(([name, value]) => (
              <tr key={name}><th scope="row">{name}</th>{box.tries.map((t) => <td key={t.sceneVisitId}>{value(t)}</td>)}</tr>
            ))}
            <tr>
              <th scope="row">Everything recorded</th>
              {box.tries.map((t) => (
                <td key={t.sceneVisitId}>
                  <button type="button" className={styles.details} onClick={() => onPick(t.seq)}><Icon icon={ExternalLink} size={14} />Visit #{t.seq}</button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {changed.length ? (
        <>
          <h4 className={styles.changedTitle}>Answers they changed</h4>
          <ul className={styles.changed}>
            {changed.map(({ t, a }) => (
              <li key={`${t.sceneVisitId}/${a.questionId}`}>
                <strong>{a.label}</strong>{box.tries.length > 1 ? ` (${label(t).replace('Try', 'try')})` : ''}
                <span>{a.picks.map((p) => p.text).join(' → ')} · {RESULT_TEXT(a)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
const isQuietTry = (box: Box, t: SceneTry): boolean => box.quiet && t.answers.length > 0;
