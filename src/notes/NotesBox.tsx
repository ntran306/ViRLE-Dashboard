// Researcher notes on the session page (D2): the run's notes, oldest first, and a box to add one. Notes are
// write-once (dashboard/notes/<runId>/<noteId>): never edited or deleted; a correction is a new note. Hidden quietly
// when signed out, when reading the notes is refused (rules not published) and for runs without a run row (the rules
// refuse notes on those). With fixtures, notes stay in this tab.
import { MessageSquarePlus, StickyNote } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { NOTE_TEXT_MAX } from '../data/dashboardRecords.ts';
import { useData } from '../data/useData.ts';
import { Icon } from '../components/Icon.tsx';
import fl from '../flags/flags.module.css';
import { fmtDateTime } from '../lib/format.ts';
import type { Session } from '../model/index.ts';
import { useNotes } from './NotesContext.ts';
import { noteEditBlocker, noteProblem } from './notesState.ts';
import styles from './notes.module.css';

export function NotesBox({ session }: { session: Session }) {
  const nt = useNotes();
  const data = useData();
  const id = useId();
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (nt.readDenied || nt.status === 'off' || session.orphan) return null;

  const notes = nt.notes.get(session.runId) ?? [];
  const blocker = noteEditBlocker({ mode: nt.mode, status: nt.status, email: nt.email, connection: data.live?.connection });
  const why = noteProblem(text);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (blocker) { setError(blocker); return; }
    if (why) { setError(why); return; }
    setSaving(true);
    setError(null);
    try {
      await nt.addNote(session.runId, text);
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={styles.box} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.title}><Icon icon={StickyNote} size={14} /> Researcher notes {notes.length ? <span className={styles.count}>{notes.length}</span> : null}</h2>
      {nt.status === 'error' ? <p className={fl.blocked} role="status">{nt.error}</p> : null}
      {notes.length ? (
        <ol className={styles.list}>
          {notes.map((n) => (
            <li key={n.id}>
              <p className={styles.text}>{n.text}</p>
              <p className={styles.meta}>{n.by} · {fmtDateTime(n.atMs)}</p>
            </li>
          ))}
        </ol>
      ) : nt.status === 'ready' ? <p className={styles.empty}>No notes yet.</p> : null}
      <form onSubmit={(e) => { void submit(e); }} className={styles.form}>
        <label htmlFor={`${id}-text`} className={styles.label}>Add a note</label>
        <textarea
          id={`${id}-text`} value={text} maxLength={NOTE_TEXT_MAX} disabled={saving || blocker !== null}
          onChange={(e) => setText(e.target.value)} placeholder="e.g. participant asked to stop for a break during M2"
        />
        <div className={styles.row}>
          <span className={styles.hint}>
            {nt.mode === 'fixture'
              ? 'Fixture data: kept in this tab only, nothing is written.'
              : <>Adds <code>dashboard/notes/{session.runId}/&lt;new id&gt;</code> = <code>{'{ text, by, atMs }'}</code>. Notes can’t be edited or deleted; a correction is a new note.</>}
          </span>
          <span className={fl.count}>{text.length} / {NOTE_TEXT_MAX}</span>
          <button type="submit" className={fl.change} disabled={saving || blocker !== null || why !== null} title={blocker ?? (why && text ? why : undefined)}>
            <Icon icon={MessageSquarePlus} size={14} />{saving ? 'Adding…' : 'Add note'}
          </button>
        </div>
      </form>
      {error ? <p className={fl.error} role="alert">{error}</p> : null}
    </section>
  );
}
