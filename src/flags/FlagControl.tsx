// Study / dev-trial label of one session plus a "Change label" button (PLAN.md §12). The dialog says exactly what
// is written; the label changes only once the server accepted the write. Errors (signed out, permission denied)
// are shown in the dialog and the label stays as it was.
import { Tag } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon.tsx';
import { StudyBadge } from '../components/StudyBadge.tsx';
import { NOTE_MAX } from '../data/flagRecord.ts';
import { useData } from '../data/useData.ts';
import type { StudyDecision } from '../model/studyFilter.ts';
import type { StudyFilterConfig } from '../model/types.ts';
import { useFlags } from './FlagsContext.ts';
import { editBlocker } from './flagState.ts';
import styles from './flags.module.css';

export function FlagControl({ runId, participantId, decision, config }: {
  runId: string; participantId: string; decision: StudyDecision; config: StudyFilterConfig | null | undefined;
}) {
  const flags = useFlags();
  const data = useData();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [devTrial, setDevTrial] = useState(!decision.included);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocker = editBlocker({ mode: flags.mode, status: flags.status, email: flags.email, connection: data.live?.connection });

  const open = () => {
    setDevTrial(!decision.included);
    setNote('');
    setError(null);
    dialog.current?.showModal();
  };
  const close = () => { if (!saving) dialog.current?.close(); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const why = editBlocker({ mode: flags.mode, status: flags.status, email: flags.email, connection: data.live?.connection });
    if (why) { setError(why); return; }
    setSaving(true);
    setError(null);
    try {
      await flags.setFlag(runId, { devTrial, note });
      dialog.current?.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // Flag rules not published yet: the automatic label only, with no control, history or error text.
  if (flags.readDenied) return <StudyBadge decision={decision} config={config} showStudy withReasons />;

  const trimmed = note.trim();
  const record = `{ devTrial: ${devTrial}, by: "${flags.email ?? '(your email)'}", atMs: <server time>${trimmed ? ', note' : ''} }`;

  return (
    <span className={styles.control}>
      <StudyBadge decision={decision} config={config} showStudy withReasons={decision.source !== 'flag'} />
      <button type="button" className={styles.change} onClick={open} disabled={blocker !== null} title={blocker ?? 'Mark this session as study data or a dev trial'}>
        <Icon icon={Tag} size={14} />Change label
      </button>
      {blocker && flags.status !== 'loading' ? <span className={styles.blocked} role="status">{flags.status === 'error' && flags.error ? flags.error : blocker}</span> : null}
      <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onCancel={(e) => { if (saving) e.preventDefault(); }}>
        <form onSubmit={submit}>
          <h2 id={titleId}>Label for {participantId}</h2>
          <fieldset disabled={saving}>
            <legend>This session is</legend>
            <label><input type="radio" name="label" checked={!devTrial} onChange={() => setDevTrial(false)} /> Study data</label>
            <label><input type="radio" name="label" checked={devTrial} onChange={() => setDevTrial(true)} /> Dev trial (hidden from study results)</label>
            <label className={styles.noteLabel}>
              Note (optional)
              <textarea value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} placeholder="e.g. headset test by the team" />
              <span className={styles.count}>{note.length} / {NOTE_MAX}</span>
            </label>
          </fieldset>
          <div className={styles.writes}>
            {flags.mode === 'fixture' ? (
              <>Fixture data: the label is kept in this tab only. Nothing is written anywhere.</>
            ) : (
              <>
                Writes <code>dashboardFlags/{runId}</code> = <code>{record}</code> and adds the same record as one new entry
                under <code>dashboardFlagHistory/{runId}</code>. Nothing else in the database changes and nothing is deleted.
              </>
            )}
          </div>
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
          <div className={styles.actions}>
            <button type="button" className={styles.secondary} onClick={close} disabled={saving}>Cancel</button>
            <button type="submit" className={styles.primary} disabled={saving}>{saving ? 'Saving…' : 'Save label'}</button>
          </div>
        </form>
      </dialog>
    </span>
  );
}
