// Name, colour and description of one label def: the picker's "Create 'xyz'" and the Settings page's edit. The name
// is checked as you type (1–40 characters, unique ignoring case); Save stays off until it is valid.
import { useId, useState, type FormEvent } from 'react';
import fl from '../flags/flags.module.css';
import { LABEL_COLORS, LABEL_DESCRIPTION_MAX, LABEL_NAME_MAX, labelDefProblem, normalizeLabelName, type LabelColor, type LabelDefInput, type LabelDefs } from '../model/labels.ts';
import { LabelChip } from './LabelChip.tsx';
import styles from './labels.module.css';

export function LabelDefForm({ defs, labelId, initial, saveText, onSave, onCancel, autoFocus = true }: {
  defs: LabelDefs;
  /** The def being edited; undefined = create. */
  labelId?: string;
  initial: LabelDefInput;
  saveText: string;
  /** Rejects with a readable Error; the form stays open and shows it. */
  onSave(input: LabelDefInput): Promise<void>;
  onCancel(): void;
  autoFocus?: boolean;
}) {
  const id = useId();
  const [name, setName] = useState(initial.name);
  const [color, setColor] = useState<LabelColor>(initial.color);
  const [description, setDescription] = useState(initial.description ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input: LabelDefInput = { name, color, archived: initial.archived, ...(description.trim() ? { description } : {}) };
  const problem = labelDefProblem(input, defs, labelId);
  const showProblem = problem !== null && name.length > 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (problem || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave({ ...input, name: normalizeLabelName(name) });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={(e) => void submit(e)} aria-labelledby={`${id}-t`}>
      <label>
        <span id={`${id}-t`}>Label name</span>
        <input type="text" value={name} maxLength={LABEL_NAME_MAX + 10} autoFocus={autoFocus} disabled={saving}
          aria-invalid={showProblem || undefined} aria-describedby={showProblem ? `${id}-p` : undefined}
          onChange={(e) => setName(e.target.value)} placeholder="e.g. Pilot cohort" />
      </label>
      <fieldset className={styles.colors} disabled={saving}>
        <legend>Colour</legend>
        {LABEL_COLORS.map((c) => (
          <label key={c} className={styles.swatch}>
            <input type="radio" name={`${id}-color`} value={c} checked={color === c} onChange={() => setColor(c)} aria-label={c} />
            <LabelChip name={normalizeLabelName(name) || 'Label'} color={c} title={c} />
          </label>
        ))}
      </fieldset>
      <label>
        Description (optional)
        <textarea value={description} maxLength={LABEL_DESCRIPTION_MAX} disabled={saving} onChange={(e) => setDescription(e.target.value)}
          placeholder="What the label means, so everyone uses it the same way" />
        <span className={fl.count}>{description.length} / {LABEL_DESCRIPTION_MAX}</span>
      </label>
      {showProblem ? <p id={`${id}-p`} className={styles.problem}>{problem}</p> : null}
      {error ? <p className={styles.problem} role="alert">{error}</p> : null}
      <div className={styles.formActions}>
        <button type="button" className={fl.secondary} onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className={fl.primary} disabled={saving || problem !== null}>{saving ? 'Saving…' : saveText}</button>
      </div>
    </form>
  );
}
