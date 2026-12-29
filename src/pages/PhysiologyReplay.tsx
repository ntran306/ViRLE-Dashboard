import { useEffect, useState } from 'react';
import { createLabApi } from '../data/labApi.ts';
import { liveView, type ReplayView } from '../physiology/live.ts';
import { signals, type PhysiologyRun } from '../physiology/review.ts';
import styles from './PhysiologyPage.module.css';

const label: Record<ReplayView['state'], string> = {
  ready: 'Receiving replay samples',
  warming_up: 'Collecting the first window',
  poor_quality: 'Incomplete sensor window',
  disconnected: 'Sensor disconnected',
  stale: 'Samples stopped',
  mismatch: 'Replay does not match this session',
  invalid: 'Unexpected replay response',
  unreachable: 'Replay service unavailable',
};
const UPDATE_MS = 2000;
const format = (value: number | undefined, digits: number, unit = '') =>
  value === undefined ? '—' : value.toFixed(digits) + unit;

export function ReplayPanel({ run }: { run: PhysiologyRun }) {
  const [key, setKey] = useState('');
  const [connection, setConnection] = useState('');
  const [reading, setReading] = useState<ReplayView | null>(null);

  const { participantId, runId, studySessionId } = run;
  useEffect(() => {
    if (!connection) return;
    const api = createLabApi(connection);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const result = await api.physiology(controller.signal);
      if (controller.signal.aborted) return;
      setReading(result.kind === 'ok' ? liveView(result.value, { participantId, runId, studySessionId }, Date.now()) : { state: 'unreachable' });
      timer = setTimeout(() => void poll(), UPDATE_MS);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [connection, participantId, runId, studySessionId]);

  return <article className={styles.card}>
    <h2>Local replay</h2>
    <p>Development preview. Replayed signals only. Automatic feedback is off.</p>
    {!connection ? <form className={styles.replayForm} onSubmit={(event) => {
      event.preventDefault();
      if (/^[a-f0-9]{32}$/.test(key)) { setConnection(key); setKey(''); }
    }}>
      <label>Replay key<input type="password" autoComplete="off" value={key} maxLength={32}
        onChange={(event) => setKey(event.target.value.trim())} /></label>
      <button type="submit" className={styles.clear} disabled={!/^[a-f0-9]{32}$/.test(key)}>Connect replay</button>
    </form> : <>
      <button type="button" className={styles.clear} onClick={() => { setConnection(''); setReading(null); }}>Disconnect replay</button>
      <p role="status">{reading ? label[reading.state] : 'Connecting to the replay service…'}</p>
      {reading?.observedAt && <>
        <p>Last sample {new Date(reading.observedAt).toLocaleTimeString('en-GB', { timeZone: 'UTC' })} UTC · Baseline {reading.baselineReady ? 'ready' : 'pending'}</p>
        <dl className={styles.replayValues}>
          <div><dt>Heart rate</dt><dd>{format(reading.heartRate, 0, ' bpm')}</dd></div>
          <div><dt>Electrodermal activity</dt><dd>{format(reading.eda, 3)}</dd></div>
          <div><dt>Skin temperature</dt><dd>{format(reading.temperature, 1, ' °C')}</dd></div>
        </dl>
        {signals.some(([id]) => reading.coverage?.[id] !== undefined) && <div>
          <h3>Rolling 60-second coverage</h3>
          {signals.map(([id, name]) => {
            const fraction = reading.coverage?.[id];
            return <div key={id} className={styles.bar}><span>{name}</span>
              {fraction !== undefined && <progress max={1} value={fraction} aria-label={name} />}
              <strong>{format(fraction === undefined ? undefined : fraction * 100, 1, '%')}</strong>
            </div>;
          })}
        </div>}
      </>}
    </>}
  </article>;
}
