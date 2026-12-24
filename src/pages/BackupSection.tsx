// Settings → Backup: saves the whole database as one JSON file on this computer. It only reads (one get() per node,
// src/data/events.ts) and sends nothing anywhere. Readers only: a viewer never gets this page.
import { DatabaseBackup } from 'lucide-react';
import { useState } from 'react';
import { Icon } from '../components/Icon.tsx';
import ui from '../components/ui.module.css';
import { readOnce } from '../data/events.ts';
import { USE_FIXTURES } from '../data/index.ts';
import { saveBlob } from '../export/download.ts';
import fl from '../flags/flags.module.css';
import lst from '../labels/labels.module.css';
import { fmtBytes } from '../lib/format.ts';
import { backupFileName, buildBackup, type Backup } from '../model/backup.ts';
import styles from './SettingsPage.module.css';

type State = { is: 'idle' } | { is: 'reading'; done: number; total: number } | { is: 'failed'; why: string }
  | { is: 'saved'; name: string; bytes: number; backup: Backup };

export function BackupSection() {
  const [state, setState] = useState<State>({ is: 'idle' });
  const run = async () => {
    setState({ is: 'reading', done: 0, total: 1 });
    try {
      const backup = await buildBackup(readOnce, (done, total) => setState({ is: 'reading', done, total }));
      const blob = new Blob([backup.json], { type: 'application/json' });
      const name = backupFileName(Date.now(), USE_FIXTURES);
      saveBlob(name, blob);
      setState({ is: 'saved', name, bytes: blob.size, backup });
    } catch (e) {
      setState({ is: 'failed', why: e instanceof Error ? e.message : String(e) });
    }
  };
  const b = state.is === 'saved' ? state.backup : null;
  return (
    <section className={styles.section} aria-labelledby="st-backup">
      <div className={styles.sectionHead}>
        <h2 id="st-backup" className={ui.sectionTitle}>Backup</h2>
        <button type="button" className={fl.change} disabled={state.is === 'reading'} onClick={() => void run()} title="Read the whole database and save it as one JSON file">
          <Icon icon={DatabaseBackup} size={14} />{state.is === 'reading' ? `Reading ${state.done} of ${state.total}…` : 'Download database (JSON)'}
        </button>
      </div>
      <p className={styles.lead}>
        Saves everything the headsets and this dashboard stored as one file on this computer: sessions, scene enter and
        leave events, tutor questions, the participant index, flags, notes, labels and surveys. All of it, whatever the
        filters say. Nothing in the database changes.
      </p>
      <p className={styles.lead}>
        Not included, because the dashboard may not read them: the lists of who may sign in, and a few rows of the first
        app version (<code>modules</code>, <code>p2</code>). An export from the Firebase console has those too.
      </p>
      <p className={styles.lead}>
        <strong>The file holds participant data.</strong> Keep it on a study computer; never put it on GitHub or in a shared public folder.
      </p>
      {USE_FIXTURES ? <p className={ui.note}>Sample data: the file holds the sample, not the study.</p> : null}
      <div role="status">
        {b && state.is === 'saved' ? (
          <p className={styles.lead}>
            Saved <code>{state.name}</code> ({fmtBytes(state.bytes)}): {count(b.runs, 'session')}, {count(b.scenes, 'scene visit')}, {count(b.events, 'event')}, {count(b.tutorQuestions, 'tutor question')}.
            {b.empty.length ? ` Nothing stored yet in: ${b.empty.join(', ')}.` : ''}
          </p>
        ) : null}
      </div>
      {state.is === 'failed' ? <p className={lst.problem} role="alert">No file was saved: {state.why}. Check the connection and try again.</p> : null}
    </section>
  );
}

const count = (n: number, one: string): string => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
