// `/settings` (PLAN §14.4): the team's shared dashboard settings, reached from the top-bar gear icon (not a tab); its
// own chunk. Two sections: Backup (BackupSection.tsx) and Labels, every custom label with its chip, colour, description,
// how many sessions use it, an archived switch and Edit, plus "New label". More sections (saved views, study filter) slot in below as their
// own <section>. Labels are never deleted: archiving hides a label from pickers and filters; sessions keep it, greyed.
import { Pencil, Plus } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { DataTable, type Column } from '../components/DataTable.tsx';
import { Icon } from '../components/Icon.tsx';
import ui from '../components/ui.module.css';
import { useData } from '../data/useData.ts';
import fl from '../flags/flags.module.css';
import { fmtDateTime } from '../lib/format.ts';
import { LabelChip } from '../labels/LabelChip.tsx';
import { LabelDefForm } from '../labels/LabelDefForm.tsx';
import { useLabels } from '../labels/LabelsContext.ts';
import { labelEditBlocker } from '../labels/labelState.ts';
import lst from '../labels/labels.module.css';
import { labelUsage, MAX_LABEL_DEFS, type LabelDef, type LabelDefInput } from '../model/labels.ts';
import { BackupSection } from './BackupSection.tsx';
import styles from './SettingsPage.module.css';

interface Row { id: string; def: LabelDef; sessions: number }

export function SettingsPage() {
  const lab = useLabels();

  return (
    <main className={ui.page}>
      <div className={ui.pageHead}>
        <h1>Settings</h1>
        <span className={ui.meta}>Shared by everyone on the reader list; every change is kept in the history.</span>
      </div>
      <BackupSection />
      {lab.visible ? <LabelsSection /> : (
        <p className={ui.notice}>
          {lab.status === 'loading' ? 'Loading labels…' : 'Labels appear here once you are signed in with an email on the reader list and the label rules are published.'}
        </p>
      )}
    </main>
  );
}

function LabelsSection() {
  const lab = useLabels();
  const data = useData();
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState<{ id?: string; initial: LabelDefInput; key: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const blocker = labelEditBlocker({ mode: lab.mode, status: lab.status, email: lab.email, connection: data.live?.connection });
  // Every session with the label on (the rules only take assignments on runs in the data); filters don't apply here.
  const usage = useMemo(() => labelUsage(lab.data), [lab.data]);
  const rows = useMemo<Row[]>(() => [...lab.data.defs].map(([id, def]) => ({ id, def, sessions: usage.get(id) ?? 0 })), [lab.data.defs, usage]);
  const full = lab.data.defs.size >= MAX_LABEL_DEFS;
  const archivedCount = rows.filter((r) => r.def.archived).length;

  const open = (id: string | undefined, initial: LabelDefInput) => {
    setEditing({ id, initial, key: Date.now() });
    setError(null);
    dialog.current?.showModal();
  };
  const close = () => { dialog.current?.close(); setEditing(null); };
  const setArchived = async (r: Row, archived: boolean) => {
    setBusy(r.id);
    setError(null);
    try {
      await lab.saveDef(r.id, { name: r.def.name, color: r.def.color, archived, ...(r.def.description ? { description: r.def.description } : {}) });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const columns: Column<Row>[] = [
    { key: 'chip', label: 'Label', value: (r) => r.def.name, render: (r) => <LabelChip name={r.def.name} color={r.def.color} archived={r.def.archived} title={r.def.description} />, csv: (r) => r.def.name },
    { key: 'color', label: 'Colour', value: (r) => r.def.color },
    { key: 'description', label: 'Description', value: (r) => r.def.description ?? '', render: (r) => r.def.description ? <span className={styles.description}>{r.def.description}</span> : <span className={ui.meta}>–</span> },
    { key: 'sessions', label: 'Sessions', num: true, value: (r) => r.sessions, title: 'Sessions that have this label switched on, in all the data (filters and the study rule ignored)' },
    { key: 'edited', label: 'Last edit', value: (r) => r.def.atMs, render: (r) => <span title={`by ${r.def.by}`}>{fmtDateTime(r.def.atMs)}</span>, csv: (r) => new Date(r.def.atMs).toISOString() },
    {
      key: 'archived', label: 'Archived', value: (r) => (r.def.archived ? 1 : 0), csv: (r) => r.def.archived,
      title: 'Archived labels are hidden from pickers and filters; sessions that have one still show it, greyed',
      render: (r) => (
        <label className={styles.switch} title={blocker ?? (r.def.archived ? 'Unarchive: offer it in pickers and filters again' : 'Archive: hide it from pickers and filters')}>
          <input type="checkbox" role="switch" checked={r.def.archived} disabled={blocker !== null || busy !== null}
            onChange={(e) => void setArchived(r, e.target.checked)} aria-label={`${r.def.name} archived`} />
          <span>{busy === r.id ? 'Saving…' : r.def.archived ? 'Archived' : 'Active'}</span>
        </label>
      ),
    },
    {
      key: 'edit', label: '', render: (r) => (
        <button type="button" className={fl.change} disabled={blocker !== null} title={blocker ?? `Rename, recolour or describe “${r.def.name}”`}
          onClick={() => open(r.id, { name: r.def.name, color: r.def.color, archived: r.def.archived, ...(r.def.description ? { description: r.def.description } : {}) })}>
          <Icon icon={Pencil} size={14} />Edit
        </button>
      ),
    },
  ];

  return (
    <section className={styles.section} aria-labelledby="st-labels">
      <div className={styles.sectionHead}>
        <h2 id="st-labels" className={ui.sectionTitle}>Labels</h2>
        <button type="button" className={fl.change} disabled={blocker !== null || full} onClick={() => open(undefined, { name: '', color: 'blue', archived: false })}
          title={blocker ?? (full ? `There are already ${MAX_LABEL_DEFS} labels (archived ones count).` : 'Create a label for the whole team')}>
          <Icon icon={Plus} size={14} />New label
        </button>
      </div>
      <p className={styles.lead}>
        Tags the team puts on sessions, next to Study / Dev trial. They never change a status, the study rule or a count:
        use them to find and filter sessions. Labels are never deleted, so archive one you no longer use.
        {' '}{rows.length} of {MAX_LABEL_DEFS} labels{archivedCount ? ` (${archivedCount} archived)` : ''}.
      </p>
      {lab.mode === 'fixture' ? <p className={ui.note}>Fixture data: changes are kept in this tab only.</p> : null}
      {error ? <p className={lst.problem} role="alert">{error}</p> : null}
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} initialSort={{ key: 'chip', dir: 1 }} caption="Labels"
        rowClassName={(r) => (r.def.archived ? styles.archivedRow : undefined)} download={{ id: 'labels', title: 'Labels' }}
        empty="No labels yet. Create one here, or from “Label” on any session page." />
      <dialog ref={dialog} className={fl.dialog} aria-label={editing?.id ? 'Edit label' : 'New label'} onClose={() => setEditing(null)}>
        {editing ? (
          <>
            <h2>{editing.id ? `Edit “${editing.initial.name}”` : 'New label'}</h2>
            <LabelDefForm key={editing.key} defs={lab.data.defs} labelId={editing.id} initial={editing.initial} saveText={editing.id ? 'Save label' : 'Create label'}
              onCancel={close} onSave={async (input) => { await lab.saveDef(editing.id, input); close(); }} />
            <p className={styles.writes}>
              {lab.mode === 'fixture' ? 'Fixture data: nothing is written anywhere.' : <>Writes <code>dashboard/labelDefs/{editing.id ?? '<new id>'}</code> and adds the same record to its history. The label id stays the same, so sessions keep it.</>}
            </p>
          </>
        ) : null}
      </dialog>
    </section>
  );
}
