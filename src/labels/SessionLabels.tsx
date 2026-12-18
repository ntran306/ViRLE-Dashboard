// Custom labels in the session page header (PLAN §14.4): the session's chips (each with an × that switches it off)
// and "+ Label", a searchable picker: type to filter, ↑ / ↓ to move, Enter to toggle, and a "Create 'xyz'" row when
// no label has that name, which opens a small name / colour / description form and then puts the new label on the
// session. Everything is hidden quietly when labels can't be read (signed out, rules not published); the picker is
// left out for runs without a run row (the rules refuse those).
import { Check, Plus, Tag } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '../components/Icon.tsx';
import { usePopoverClose } from '../components/usePopoverClose.ts';
import { useData } from '../data/useData.ts';
import fl from '../flags/flags.module.css';
import { fmtDateTime } from '../lib/format.ts';
import {
  activeLabelIds, findLabelByName, MAX_LABELS_PER_SESSION, normalizeLabelName, pickerLabels, searchLabels, sessionLabelChips,
  type LabelChip as Chip, type LabelOption,
} from '../model/labels.ts';
import type { Session } from '../model/index.ts';
import { LabelChip } from './LabelChip.tsx';
import { LabelDefForm } from './LabelDefForm.tsx';
import { useLabels } from './LabelsContext.ts';
import { labelEditBlocker } from './labelState.ts';
import styles from './labels.module.css';

const chipTitle = (c: Chip) =>
  [c.name + (c.archived ? ' (archived)' : ''), c.description, `Added by ${c.by} on ${fmtDateTime(c.atMs)}`, c.note ? `“${c.note}”` : '']
    .filter(Boolean).join('\n');

export function SessionLabels({ session }: { session: Session }) {
  const lab = useLabels();
  const data = useData();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!lab.visible) return null;
  const blocker = labelEditBlocker({ mode: lab.mode, status: lab.status, email: lab.email, connection: data.live?.connection });
  const chips = sessionLabelChips(session.runId, lab.data);
  const editable = !session.orphan;

  const remove = (c: Chip) => {
    setBusy(c.id);
    setError(null);
    lab.setLabel(session.runId, c.id, false).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err))).finally(() => setBusy(null));
  };

  return (
    <span className={styles.bar} aria-label="Custom labels">
      {chips.map((c) => (
        <LabelChip key={c.id} name={c.name} color={c.color} archived={c.archived} title={chipTitle(c)}
          onRemove={editable ? () => remove(c) : undefined} removeDisabled={blocker !== null || busy !== null} removeTitle={blocker ?? undefined} />
      ))}
      {editable ? <LabelPicker session={session} blocker={blocker} onError={setError} /> : null}
      {error ? <span className={styles.error} role="alert">{error}</span> : null}
    </span>
  );
}

type Row = { kind: 'label'; option: LabelOption } | { kind: 'create'; name: string };

function LabelPicker({ session, blocker, onError }: { session: Session; blocker: string | null; onError: (m: string | null) => void }) {
  const lab = useLabels();
  const menu = useRef<HTMLDetailsElement>(null);
  const search = useRef<HTMLInputElement>(null);
  usePopoverClose(menu);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { runId } = session;
  const on = useMemo(() => new Set(activeLabelIds(runId, lab.data)), [runId, lab.data]);
  // Archived labels only when this session has them (so they can be switched off); they can't be switched on.
  const options = useMemo(() => (open ? pickerLabels(lab.data, [runId]) : []), [open, lab.data, runId]);
  const rows = useMemo<Row[]>(() => {
    const hits: Row[] = searchLabels(options, query).map((option) => ({ kind: 'label', option }));
    const name = normalizeLabelName(query);
    return name && !findLabelByName(lab.data.defs, name) ? [...hits, { kind: 'create', name }] : hits;
  }, [options, query, lab.data.defs]);
  const archivedMatch = useMemo(() => {
    const hit = findLabelByName(lab.data.defs, query);
    return hit && hit[1].archived && !on.has(hit[0]) ? hit[1].name : null;
  }, [lab.data.defs, query, on]);
  const full = on.size >= MAX_LABELS_PER_SESSION;
  const current = Math.min(active, Math.max(rows.length - 1, 0));

  useEffect(() => { if (open && creating === null) search.current?.focus(); }, [open, creating]);

  const reset = () => { setQuery(''); setActive(0); setCreating(null); setError(null); };
  const toggle = async (o: LabelOption) => {
    const next = !on.has(o.id);
    if (next && (o.def.archived || full)) return;
    setBusy(true);
    setError(null);
    onError(null);
    try {
      await lab.setLabel(runId, o.id, next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const choose = (r: Row | undefined) => {
    if (!r || busy) return;
    if (r.kind === 'create') { if (!full) setCreating(r.name); return; }
    void toggle(r.option);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(current + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(current - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(rows[current]); }
  };
  const optionId = (i: number) => `${listId}-${i}`;

  return (
    <details ref={menu} className={styles.picker} data-popover
      onToggle={(e) => { const o = e.currentTarget.open; setOpen(o); if (!o) reset(); }}>
      <summary className={fl.change} aria-disabled={blocker !== null || undefined} title={blocker ?? 'Add or remove custom labels on this session'}
        onClick={(e) => { if (blocker) e.preventDefault(); }}>
        <Icon icon={Tag} size={14} />Label
      </summary>
      {open ? (
        <div className={styles.pickerPanel}>
          {creating !== null ? (
            <LabelDefForm
              defs={lab.data.defs} initial={{ name: creating, color: 'blue', archived: false }} saveText="Create and add"
              onCancel={() => setCreating(null)}
              onSave={async (input) => {
                const id = await lab.saveDef(undefined, input);
                try {
                  await lab.setLabel(runId, id, true);
                } catch (err) {
                  // The label exists now; only adding it to the session failed.
                  setError(`Created “${input.name}”, but adding it failed: ${err instanceof Error ? err.message : String(err)}`);
                }
                setCreating(null);
                setQuery('');
              }}
            />
          ) : (
            <>
              <input ref={search} className={styles.search} type="text" value={query} placeholder="Find or create a label"
                role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list" aria-label="Find or create a label"
                aria-activedescendant={rows.length ? optionId(current) : undefined}
                onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey} />
              <ul id={listId} className={styles.options} role="listbox" aria-label="Labels" aria-multiselectable="true" aria-busy={busy || undefined}>
                {rows.map((r, i) => {
                  if (r.kind === 'create') {
                    return (
                      <li key="create" id={optionId(i)} role="option" aria-selected={i === current} aria-disabled={full || undefined}
                        className={`${styles.option} ${rows.length > 1 ? styles.create : ''}`}
                        onPointerDown={(e) => e.preventDefault()} onClick={() => choose(r)} onPointerEnter={() => setActive(i)}
                        title={full ? `A session can have at most ${MAX_LABELS_PER_SESSION} labels.` : undefined}>
                        <span className={styles.check}><Icon icon={Plus} size={14} /></span>
                        <span>Create <strong>“{r.name}”</strong></span>
                      </li>
                    );
                  }
                  const { option: o } = r;
                  const isOn = on.has(o.id);
                  const blocked = !isOn && (o.def.archived || full);
                  return (
                    <li key={o.id} id={optionId(i)} role="option" aria-selected={i === current} aria-checked={isOn} aria-disabled={blocked || undefined}
                      className={styles.option} onPointerDown={(e) => e.preventDefault()} onClick={() => choose(r)} onPointerEnter={() => setActive(i)}
                      title={o.def.description}>
                      <span className={styles.check}>{isOn ? <Icon icon={Check} size={14} /> : null}</span>
                      <LabelChip name={o.def.name} color={o.def.color} archived={o.def.archived} title={o.def.description ?? o.def.name} />
                    </li>
                  );
                })}
              </ul>
              {!rows.length ? <p className={styles.empty}>{lab.data.defs.size ? 'No label matches.' : 'No labels yet: type a name to create the first.'}</p> : null}
              {archivedMatch ? <p className={styles.hint}>“{archivedMatch}” is archived. Unarchive it in Settings to use it again.</p> : null}
              {full ? <p className={styles.hint}>This session has {MAX_LABELS_PER_SESSION} labels, the most it can have. Remove one to add another.</p> : null}
              {lab.mode === 'fixture' ? <p className={styles.hint}>Fixture data: labels are kept in this tab only.</p> : null}
              {error ? <p className={styles.problem} role="alert">{error}</p> : null}
            </>
          )}
        </div>
      ) : null}
    </details>
  );
}
