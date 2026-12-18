// Pure helpers behind the label UI: whether editing is possible, error text, pending writes and the fixture demo set.
// No React, no Firebase.
import { editBlocker, isPermissionDenied, type BlockerWords, type EditContext } from '../flags/flagState.ts';
import { LABEL_COLORS, type LabelAssign, type LabelData, type LabelDef } from '../model/labels.ts';

const LABEL_WORDS: BlockerWords = {
  signIn: 'Sign in to change labels.',
  failed: 'Labels could not be loaded, so they can’t be changed.',
  loading: 'Loading labels…',
  offline: 'Offline: labels can be changed once the connection is back.',
};

/** Why labels can't be changed right now, or null when they can (same conditions as Change label and Set status). */
export function labelEditBlocker(c: EditContext): string | null {
  return editBlocker(c, LABEL_WORDS);
}

/** A readable message for a failed label read or write. */
export function labelErrorMessage(err: unknown): string {
  if (isPermissionDenied(err)) {
    return 'The database refused this (permission denied). Your email must be on the reader list, and the label rules must be published.';
  }
  const message = err instanceof Error ? err.message : String(err);
  return message || 'Unknown error.';
}

/** Key of one assignment in the pending map. */
export const assignKey = (runId: string, labelId: string): string => `${runId}\u0000${labelId}`;

/**
 * What to show while writes are in flight: the server's data, except that defs / assignments with a pending write keep
 * their value from before it (the SDK applies a write locally at once and rolls it back on a refusal, so without this
 * a denied write would flash). Same idea as visibleFlags. Returns `server` itself when nothing is pending.
 */
export function visibleLabels(
  server: LabelData,
  pendingDefs: ReadonlyMap<string, LabelDef | null>,
  pendingAssigns: ReadonlyMap<string, LabelAssign | null>,
): LabelData {
  if (!pendingDefs.size && !pendingAssigns.size) return server;
  const defs = new Map(server.defs);
  for (const [id, before] of pendingDefs) { if (before) defs.set(id, before); else defs.delete(id); }
  const assigns = new Map([...server.assigns].map(([runId, m]) => [runId, new Map(m)]));
  for (const [key, before] of pendingAssigns) {
    const [runId, labelId] = key.split('\u0000');
    const m = assigns.get(runId) ?? new Map<string, LabelAssign>();
    if (before) m.set(labelId, before); else m.delete(labelId);
    if (m.size) assigns.set(runId, m); else assigns.delete(runId);
  }
  return { defs, assigns };
}

const DEMO_NAMES = ['Pilot cohort', 'Retest', 'Audio issue', 'Tracking lost', 'Needs review', 'Teacher present', 'Left-handed', 'Glasses', 'Spring course', 'Excluded (draft)'];

/**
 * Fixture mode only (VITE_FIXTURE_LABELS=1): `nLabels` defs, the last one archived, on the first `nSessions` runs
 * (1–4 labels each, deterministic), so the label views can be seen and timed without a database.
 */
export function demoLabelData(runIds: readonly string[], nowMs: number, nLabels = 10, nSessions = 60): LabelData {
  const defs = new Map<string, LabelDef>();
  const ids: string[] = [];
  for (let i = 0; i < nLabels; i++) {
    const id = `-Ofixture${String(i).padStart(11, '0')}`;
    ids.push(id);
    defs.set(id, {
      name: DEMO_NAMES[i % DEMO_NAMES.length] + (i >= DEMO_NAMES.length ? ` ${Math.floor(i / DEMO_NAMES.length) + 1}` : ''),
      color: LABEL_COLORS[i % LABEL_COLORS.length], archived: i === nLabels - 1, by: 'fixture', atMs: nowMs - (nLabels - i) * 86_400_000,
      ...(i % 3 === 0 ? { description: `Demo label ${i + 1} (fixture data, not saved)` } : {}),
    });
  }
  const assigns = new Map<string, Map<string, LabelAssign>>();
  runIds.slice(0, nSessions).forEach((runId, r) => {
    const m = new Map<string, LabelAssign>();
    const count = 1 + (r % 4);
    for (let k = 0; k < count; k++) m.set(ids[(r * 3 + k * 7) % nLabels], { on: true, by: 'fixture', atMs: nowMs - r * 3_600_000 });
    assigns.set(runId, m);
  });
  return { defs, assigns };
}
