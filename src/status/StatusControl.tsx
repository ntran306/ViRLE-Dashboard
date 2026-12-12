// Session status badge plus "Set status" and "Mark complete" buttons (status override, dashboardStatus/, B1). The
// dialog sets the overall session status only (module data always stays as recorded) and needs a reason
// (≥ REASON_MIN characters) for every override and every clear; it says exactly what is written, and the badge
// changes only once the server accepted the write. With an override in effect the automatic status shows beside
// the badge. Hidden quietly when signed out, when reading the overrides is refused (rules not published) and for
// runs without a run row (the rules refuse those).
import { CircleCheck, ListChecks } from 'lucide-react';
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
import { clearInput, draftFor, draftInput, markCompleted, REASON_MIN, reasonProblem, recordedStatus, statusEditBlocker, type Choice, type StatusDraft } from './statusState.ts';
import styles from './status.module.css';

/** The record text shown in the dialog, e.g. { status: "completed", by: …, atMs: <server time> }. */
function recordText(input: StatusInput | null, email: string): string {
  if (!input) return '';
  const fields: string[] = [];
  if (input.cleared) fields.push('cleared: true');
  else fields.push(`status: "${input.status}"`);
  fields.push(`by: "${email}"`, 'atMs: <server time>');
  if (input.note) fields.push('note: <your reason>');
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
  const [tried, setTried] = useState(false);
  const reasonBox = useRef<HTMLTextAreaElement>(null);
  const ctx = { mode: st.mode, status: st.status, email: st.email, connection: data.live?.connection };
  const blocker = statusEditBlocker(ctx);
  const recorded = recordedStatus(session);
  const badge = (
    <>
      <StatusBadge status={session.status} endReason={session.endReason} override={session.override} recorded={session.recordedStatus} />
      {session.override ? <span className={styles.auto} title="The status the counting rules give from the recorded data">automatic: {statusWord(recorded)}</span> : null}
    </>
  );

  // Signed out, rules not published, or a run the rules can't take: the badge only, no control, no error text.
  if (st.readDenied || st.status === 'off' || session.orphan) return <span className={fl.control}>{badge}</span>;

  const input = draftInput(draft);
  const reasonWhy = reasonProblem(draft.note);
  const active = Boolean(session.override);
  const email = st.email ?? '(your email)';

  const open = (start: StatusDraft = draftFor(session)) => {
    setDraft(start);
    setError(null);
    setTried(false);
    dialog.current?.showModal();
    // Mark complete: the status is picked, the reason is what is left to give.
    if (start.status !== 'recorded') reasonBox.current?.focus();
  };
  const close = () => { if (!saving) dialog.current?.close(); };

  const save = async (what: StatusInput | null) => {
    const why = statusEditBlocker(ctx);
    if (why) { setError(why); return; }
    if (!what) { setTried(true); setError(reasonWhy ?? 'Pick a status, or clear the override.'); return; }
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
  const clear = () => { void save(clearInput(draft.note)); };
  const showReasonWhy = reasonWhy !== null && (tried || draft.note.length > 0);
  const statusOptions: Choice<OverrideStatus>[] = ['recorded', ...OVERRIDE_STATUSES];

  return (
    <span className={fl.control}>
      {badge}
      <button type="button" className={fl.change} onClick={() => open()} disabled={blocker !== null} title={blocker ?? 'Set the session’s overall status by hand; module data stays as recorded'}>
        <Icon icon={ListChecks} size={14} />Set status
      </button>
      {session.status !== 'completed' ? (
        <button type="button" className={fl.change} onClick={() => open(markCompleted(session, ''))} disabled={blocker !== null}
          title={blocker ?? 'Set the overall status to completed, with a reason; module data stays as recorded'}>
          <Icon icon={CircleCheck} size={14} />Mark complete
        </button>
      ) : null}
      {blocker && st.status === 'error' ? <span className={fl.blocked} role="status">{st.error ?? blocker}</span> : null}
      <dialog ref={dialog} className={`${fl.dialog} ${styles.dialog}`} aria-labelledby={titleId} onCancel={(e) => { if (saving) e.preventDefault(); }}>
        <form onSubmit={submit}>
          <h2 id={titleId}>Status for {session.participantId}</h2>
          <p className={styles.lede}>
            The automatic status (counting rules) is <strong>{statusWord(recorded)}</strong>
            {session.recordedStatus && session.recordedStatus !== recorded ? <>; the headset recorded <strong>{statusWord(session.recordedStatus)}</strong></> : null}.
            {active ? <> The final status now is <strong>{statusWord(session.status)}</strong>, set by hand.</> : null}
            {' '}What you set here replaces the overall status in every count and export, tagged “manual”; module data and the recorded data are not changed.
          </p>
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
            {recorded !== 'completed' && draft.status !== 'completed' ? (
              <button type="button" className={styles.shortcut} onClick={() => setDraft((d) => markCompleted(session, d.note))}>
                Mark complete
              </button>
            ) : null}
            <label className={fl.noteLabel}>
              Reason (required, at least {REASON_MIN} characters)
              <textarea
                ref={reasonBox} value={draft.note} maxLength={NOTE_MAX} required minLength={REASON_MIN}
                aria-invalid={showReasonWhy || undefined} aria-describedby={showReasonWhy ? `${titleId}-why` : undefined}
                onChange={(e) => { const note = e.target.value; setDraft((d) => ({ ...d, note })); }}
                placeholder="e.g. participant did everything asked; the headset was closed early"
              />
              <span className={fl.count}>{draft.note.length} / {NOTE_MAX}</span>
            </label>
            {showReasonWhy ? <p id={`${titleId}-why`} className={styles.reasonWhy}>{reasonWhy}</p> : null}
          </fieldset>
          <div className={fl.writes}>
            {draft.status !== 'recorded' && !input ? (
              <>Give a reason to save: an override without one can’t be saved.</>
            ) : st.mode === 'fixture' ? (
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
              <button type="button" className={`${fl.secondary} ${styles.clear}`} onClick={clear} disabled={saving || reasonWhy !== null}
                title={reasonWhy ?? `Writes { cleared: true, by, atMs, note } to dashboardStatus/${session.runId} plus a history entry; the automatic status applies again`}>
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
