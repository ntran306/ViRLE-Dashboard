import { Activity, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { matchesRun, maxBundleBytes, maxReviewBytes, parseReview, parseReviewBundle, ratings, signals, type Review } from '../physiology/review.ts';
import styles from './PhysiologyPage.module.css';
import { ReplayPanel } from './PhysiologyReplay.tsx';

const showReplay = import.meta.env.DEV && import.meta.env.VITE_DATA_SOURCE === 'fixture';

const time = (stamp: string) => new Date(stamp).toLocaleTimeString('en-GB', { timeZone: 'UTC' });
const flagLabels: Record<string, string> = {
  overlaps_logged_pause: 'Pause overlap', overlaps_logged_assessment: 'Assessment overlap',
  overlaps_task_transition: 'Activity change', overlaps_run_transition: 'Run transition',
  incomplete_sensor_window: 'Incomplete samples',
  overlaps_baseline: 'Baseline overlap', missing_usable_baseline: 'Baseline unavailable',
  incomplete_session_export: 'Incomplete session export',
};

export function PhysiologyPage() {
  const { sessions } = useAnalysis();
  const [runId, setRunId] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const version = useRef(0);
  const run = sessions.find((entry) => entry.runId === runId);
  const data = run && review && matchesRun(review, run) ? review : null;
  const rows = data?.checkIns ?? [];
  const saved = rows.filter((row) => row.sensorWindowStartUtc);
  const current = saved.find((row) => row.workloadCheckInId === selected) ?? saved[0];

  async function importReview(file: File) {
    const request = ++version.current;
    setError('');
    setReview(null);
    setSelected('');
    try {
      const zip = file.name.toLowerCase().endsWith('.zip');
      if (file.size > (zip ? maxBundleBytes : maxReviewBytes)) {
        throw new Error(zip ? 'Choose a session ZIP up to 128 MB or import its compact review JSON.' : 'Choose a review JSON up to 2 MB.');
      }
      const parsed = zip ? parseReviewBundle(new Uint8Array(await file.arrayBuffer())) : parseReview(JSON.parse(await file.text()));
      if (!run || !matchesRun(parsed, run)) throw new Error('The participant ID and study session ID must match the selected dashboard session.');
      if (request === version.current) setReview(parsed);
    } catch (failure) {
      if (request === version.current) setError(failure instanceof SyntaxError ? 'The file contains invalid review JSON.' :
        failure instanceof Error ? failure.message : 'Unable to read the review.');
    }
  }

  return <section className={styles.page} aria-labelledby="physiology-title">
    <header className={styles.hero}>
      <div><Activity size={23} aria-hidden="true" /><h1 id="physiology-title">Physiology</h1>
        <p>Review EmotiBit coverage and workload ratings for a recorded session.</p></div>
      <span className={styles.badge}>Recorded data · Review only</span>
    </header>
    <div className={styles.controls}>
      <label>Session<select value={run?.runId ?? ''} onChange={(event) => {
        const nextRun = sessions.find((entry) => entry.runId === event.target.value);
        version.current++;
        setRunId(event.target.value);
        if (!nextRun || !review || !matchesRun(review, nextRun)) { setReview(null); setSelected(''); }
        setError('');
      }}>
        <option value="">Select a session</option>
        {sessions.map((session) => <option key={session.runId} value={session.runId}>
          {session.participantId} · {new Date(session.startedMs).toLocaleString()} · {session.runId}
        </option>)}
      </select></label>
      <label className={styles.upload} aria-disabled={!run}><Upload size={17} aria-hidden="true" /> Import session ZIP or review JSON
        <input type="file" accept=".zip,.json,application/zip,application/json" disabled={!run} onChange={(event) => {
          const file = event.target.files?.[0]; event.target.value = ''; if (file) void importReview(file);
        }} />
      </label>
      {data && <button type="button" className={styles.clear} onClick={() => { version.current++; setReview(null); }}><X size={17} /> Clear review</button>}
    </div>
    {!sessions.length && <p className={styles.hint}>No sessions match the current filters. Enable Show dev trials to review a test run.</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    <dl className={styles.metrics}>
      {[
        ['Saved ratings', data ? saved.length : '—', 'Check-ins with a recorded response'],
        ['Passed window checks', data ? saved.filter((row) => row.status === 'ready_for_review').length : '—', 'Before researcher review'],
        ['Flagged windows', data ? saved.filter((row) => row.status === 'review').length : '—', 'Review before model evaluation'],
        ['Baseline', data?.baselineUsable == null ? '—' : data.baselineUsable ? 'Usable' : 'Unavailable', 'Seated reference recording'],
      ].map(([label, value, help]) => <div key={label}><dt>{label}</dt><dd>{value}</dd><small>{help}</small></div>)}
    </dl>
    {showReplay && run && <ReplayPanel key={JSON.stringify([run.participantId, run.runId, run.studySessionId])} run={run} />}
    {!data ? <div className={styles.card}><h2>Review a recording</h2>
      <p>Select a session and import its EmotiBit session ZIP or workload review JSON. Imported files stay in this tab.</p></div> : <>
      {current && <>
        <label className={styles.window}>Check-in<select value={current.workloadCheckInId} onChange={(event) => setSelected(event.target.value)}>
          {saved.map((row) => <option key={row.workloadCheckInId} value={row.workloadCheckInId}>
            Module {row.moduleId} / {row.stepId} · {time(row.referenceAtUtc)} UTC
          </option>)}
        </select></label>
        <div className={styles.panels}>
          <article className={styles.card}><h2>Signal coverage</h2>
            <p>{time(current.sensorWindowStartUtc!)}–{time(current.sensorWindowEndUtc!)} UTC · 60-second window</p>
            {signals.map(([key, label]) => <div className={styles.bar} key={key}><span>{label}</span>
              <progress aria-label={label} max={1} value={current.coverage[key] ?? 0} hidden={current.coverage[key] === undefined} />
              <strong>{current.coverage[key] === undefined ? '—' : `${(current.coverage[key] * 100).toFixed(1)}%`}</strong></div>)}
          </article>
          <article className={styles.card}><h2>Workload ratings</h2><p>Learner-reported ratings on a 0–10 scale.</p>
            {ratings.map(([key, label]) => <div className={styles.bar} key={key}><span>{label}</span>
              <meter aria-label={label} min={0} max={10} value={current[key] ?? 0} /><strong>{current[key]}</strong></div>)}
          </article>
        </div>
      </>}
      <article className={styles.card}><h2>Check-in history</h2>
        {run?.studySessionId && <p>Study session {data.studySessionId}. Check-ins may come from more than one run.</p>}
        {!rows.length ? <p>No check-ins in this review.</p> : <div className={styles.table}><table><thead><tr><th>Activity</th><th>Task-end mark (UTC)</th><th>Window review</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.workloadCheckInId}>
            <td>Module {row.moduleId} / {row.stepId}{row.runId && <> · Run {row.runId}</>}</td><td>{row.referenceAtUtc}</td>
            <td>{row.flags.length ? row.flags.map((flag) => flagLabels[flag] ?? flag.replaceAll('_', ' ')).join(', ') :
              row.status === 'ready_for_review' ? 'Passed window checks' : row.status === 'unanswered' ? 'No saved rating' :
                row.status === 'skipped' ? 'Skipped' : 'Needs review'}</td></tr>)}</tbody></table></div>}
      </article>
    </>}
  </section>;
}
