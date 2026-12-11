// Session status badge plus a "Set status" button (status override, dashboardStatus/). The dialog sets the overall
// session status only (module data always stays as recorded); it says exactly what is written, and the badge
// changes only once the server accepted the write. Hidden quietly when signed out, when reading the overrides
// is refused (rules not published) and for runs without a run row (the rules refuse those).
import { ListChecks } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { NOTE_MAX } from '../data/flagRecord.ts';
import type { StatusInput } from '../data/statusOverrides.ts';
import { useData } from '../data/useData.ts';
import fl from '../flags/flags.module.css';
import type { Session } from '../model/index.ts';
import { OVERRIDE_STATUSES, statusWord, type OverrideStatus } from '../model/statusOverride.ts';
import { useStatusOverrides } from './StatusContext.ts';
import { draftFor, draftInput, markCompleted, recordedStatus, statusEditBlocker, type Choice, type StatusDraft } from './statusState.ts';
import styles from './status.module.css';

/** The record text shown in the dialog, e.g. { status: "completed", by: …, atMs: <server time> }. */
function recordText(input: StatusInput | null, email: string): string {
  if (!input) return '';
  const fields: string[] = [];
  if (input.cleared) fields.push('cleared: true');
  else fields.push(`status: "${input.status}"`);
  fields.push(`by: "${email}"`, 'atMs: <server time>');
  if (input.note) fields.push('note');
  return `{ ${fields.join(', ')} }`;
}

export function StatusControl({ session }: { session: Session }) {
  const st = useStatusOverrides();
  const data = useData();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [draft, setDraft] = useState<StatusDraft>(() => draftFor(session));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ctx = { mode: st.mode, status: st.status, email: st.email, connection: data.live?.connection };
  const blocker = statusEditBlocker(ctx);
  const badge = <StatusBadge status={session.status} endReason={session.endReason} override={session.override} recorded={session.recordedStatus} />;

  // Signed out, rules not published, or a run the rules can't take: the badge only, no control, no error text.
  if (st.readDenied || st.status === 'off' || session.orphan) return badge;

  const recorded = recordedStatus(session);
  const input = draftInput(draft);
  const active = Boolean(session.override);
  const email = st.email ?? '(your email)';

  const open = () => {
    setDraft(draftFor(session));
    setError(null);
    dialog.current?.showModal();
  };
  const close = () => { if (!saving) dialog.current?.close(); };

  const save = async (what: StatusInput | null) => {
    const why = statusEditBlocker(ctx);
    if (why) { setError(why); return; }
    if (!what) { setError('Pick a status, or clear the override.'); return; }
    setSaving(true);
    setError(null);
    try {
      await st.setStatus(session.runId, what);
      dialog.current?.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void save(input); };
  const clear = () => { const note = draft.note.trim(); void save({ cleared: true, ...(note ? { note } : {}) }); };
  const statusOptions: Choice<OverrideStatus>[] = ['recorded', ...OVERRIDE_STATUSES];

  return (
    <span className={fl.control}>
      {badge}
      <button type="button" className={fl.change} onClick={open} disabled={blocker !== null} title={blocker ?? 'Set the session’s overall status by hand; module data stays as recorded'}>
        <Icon icon={ListChecks} size={14} />Set status
      </button>
      {blocker && st.status === 'error' ? <span className={fl.blocked} role="status">{st.error ?? blocker}</span> : null}
      <dialog ref={dialog} className={`${fl.dialog} ${styles.dialog}`} aria-labelledby={titleId} onCancel={(e) => { if (saving) e.preventDefault(); }}>
        <form onSubmit={submit}>
          <h2 id={titleId}>Status for {session.participantId}</h2>
          <p className={styles.lede}>The headset recorded this session as <strong>{statusWord(recorded)}</strong>. What you set here replaces the overall status in every count and export; module data and the recorded data are not changed.</p>
          <fieldset disabled={saving} className={styles.fields}>
            <legend>Session status</legend>
            <div className={styles.segmented} role="radiogroup" aria-label="Session status">
              {statusOptions.map((c) => (
                <label key={c} className={styles.segment}>
                  <input type="radio" name="status" checked={draft.status === c} onChange={() => setDraft((d) => ({ ...d, status: c }))} />
                  <span>{c === 'recorded' ? `As recorded` : statusWord(c)}</span>
                </label>
              ))}
            </div>
            {recorded !== 'completed' ? (
              <button type="button" className={styles.shortcut} onClick={() => setDraft((d) => markCompleted(session, d.note))}>
                Mark completed
              </button>
            ) : null}
            <label className={fl.noteLabel}>
              Note (optional)
              <textarea value={draft.note} maxLength={NOTE_MAX} onChange={(e) => { const note = e.target.value; setDraft((d) => ({ ...d, note })); }} placeholder="e.g. participant did everything asked; the headset was closed early" />
              <span className={fl.count}>{draft.note.length} / {NOTE_MAX}</span>
            </label>
          </fieldset>
          <div className={fl.writes}>
            {st.mode === 'fixture' ? (
              <>Fixture data: the status is kept in this tab only. Nothing is written anywhere.</>
            ) : input ? (
              <>
                Writes <code>dashboardStatus/{session.runId}</code> = <code>{recordText(input, email)}</code> and adds the same record
                as one new entry under <code>dashboardStatusHistory/{session.runId}</code>. Headset data is not touched and nothing is deleted.
              </>
            ) : (
              <>The status is “as recorded”: nothing to save. {active ? 'Use Clear override to go back to the recorded status.' : ''}</>
            )}
          </div>
          {error ? <p className={fl.error} role="alert">{error}</p> : null}
          <div className={`${fl.actions} ${styles.actions}`}>
            {active ? (
              <button type="button" className={`${fl.secondary} ${styles.clear}`} onClick={clear} disabled={saving}
                title={`Writes { cleared: true, by, atMs } to dashboardStatus/${session.runId} plus a history entry; the recorded status applies again`}>
                Clear override
              </button>
            ) : null}
            <button type="button" className={fl.secondary} onClick={close} disabled={saving}>Cancel</button>
            <button type="submit" className={fl.primary} disabled={saving || !input}>{saving ? 'Saving…' : 'Save status'}</button>
          </div>
        </form>
      </dialog>
    </span>
  );
}
