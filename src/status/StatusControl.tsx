// Session status badge plus a "Set status" button (status override, dashboardStatus/). The dialog sets the overall
// status and, if wanted, the state of each module the session reached; it says exactly what is written, and the
// badge changes only once the server accepted the write. Hidden quietly when signed out, when reading the overrides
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
import {
  OVERRIDE_MODULE_STATES, OVERRIDE_STATUSES, stateWord, statusWord, type OverrideModule, type OverrideModuleState, type OverrideStatus,
} from '../model/statusOverride.ts';
import { useStatusOverrides } from './StatusContext.ts';
import { allCompleted, draftFor, draftInput, reachedModules, recordedState, statusEditBlocker, type Choice, type StatusDraft } from './statusState.ts';
import styles from './status.module.css';

/** The record text shown in the dialog, e.g. { status: "completed", modules: { M4: "completed" }, by: …, atMs: <server time> }. */
function recordText(input: StatusInput | null, email: string): string {
  if (!input) return '';
  const fields: string[] = [];
  if (input.cleared) fields.push('cleared: true');
  else {
    if (input.status) fields.push(`status: "${input.status}"`);
    const mods = Object.entries(input.modules ?? {}).map(([m, st]) => `${m}: "${st}"`);
    if (mods.length) fields.push(`modules: { ${mods.join(', ')} }`);
  }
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
  const badge = <StatusBadge status={session.status} endReason={session.endReason} override={session.override} />;

  // Signed out, rules not published, or a run the rules can't take: the badge only, no control, no error text.
  if (st.readDenied || st.status === 'off' || session.orphan) return badge;

  const reached = reachedModules(session);
  const recordedStatus = session.override?.statusOriginal ?? session.status;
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
    if (!what) { setError('Pick a status or a module state, or clear the override.'); return; }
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
  const setModule = (m: OverrideModule, c: Choice<OverrideModuleState>) => setDraft((d) => ({ ...d, modules: { ...d.modules, [m]: c } }));
  const statusOptions: Choice<OverrideStatus>[] = ['recorded', ...OVERRIDE_STATUSES];

  return (
    <span className={fl.control}>
      {badge}
      <button type="button" className={fl.change} onClick={open} disabled={blocker !== null} title={blocker ?? 'Set the session’s status by hand, e.g. when a module was cut short on purpose'}>
        <Icon icon={ListChecks} size={14} />Set status
      </button>
      {blocker && st.status === 'error' ? <span className={fl.blocked} role="status">{st.error ?? blocker}</span> : null}
      <dialog ref={dialog} className={`${fl.dialog} ${styles.dialog}`} aria-labelledby={titleId} onCancel={(e) => { if (saving) e.preventDefault(); }}>
        <form onSubmit={submit}>
          <h2 id={titleId}>Status for {session.participantId}</h2>
          <p className={styles.lede}>The headset recorded this session as <strong>{statusWord(recordedStatus)}</strong>. What you set here replaces it in every count and export; the recorded data is not changed.</p>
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
            {reached.length ? (
              <>
                <div className={styles.modulesHead}>
                  <span className={styles.subLegend}>Modules reached</span>
                  <button type="button" className={styles.shortcut} onClick={() => setDraft((d) => allCompleted(session, d.note))}>
                    Mark completed (all modules reached)
                  </button>
                </div>
                <div className={styles.modules}>
                  {reached.map((m) => {
                    const id = `${titleId}-${m}`;
                    const c = draft.modules[m] ?? 'recorded';
                    return (
                      <div key={m} className={styles.moduleRow} data-changed={c !== 'recorded' || undefined}>
                        <label htmlFor={id} className={styles.moduleName}>
                          <span className={styles.dot} style={{ background: `var(--mod-${m})` }} aria-hidden="true" />{m}
                        </label>
                        <span className={styles.recorded}>recorded {stateWord(recordedState(session, m))}</span>
                        <select id={id} value={c} onChange={(e) => setModule(m, e.target.value as Choice<OverrideModuleState>)}>
                          <option value="recorded">As recorded</option>
                          {OVERRIDE_MODULE_STATES.map((s) => <option key={s} value={s}>{stateWord(s)}</option>)}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : null}
            <label className={fl.noteLabel}>
              Note (optional)
              <textarea value={draft.note} maxLength={NOTE_MAX} onChange={(e) => { const note = e.target.value; setDraft((d) => ({ ...d, note })); }} placeholder="e.g. M4 cut short by the team: participant did everything asked" />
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
              <>Everything is “as recorded”: nothing to save. {active ? 'Use Clear override to go back to the recorded values.' : ''}</>
            )}
          </div>
          {error ? <p className={fl.error} role="alert">{error}</p> : null}
          <div className={`${fl.actions} ${styles.actions}`}>
            {active ? (
              <button type="button" className={`${fl.secondary} ${styles.clear}`} onClick={clear} disabled={saving}
                title={`Writes { cleared: true, by, atMs } to dashboardStatus/${session.runId} plus a history entry; the recorded values apply again`}>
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
