// Custom session labels (PLAN.md §14). One of the writing files listed in src/data/readOnly.test.ts; it writes ONLY
// labels, in two kinds of root update():
//   dashboard/labelDefs/<labelId>                  + write-once dashboard/labelDefHistory/<labelId>/<entryId>
//     a label def (create, rename, recolour, describe, archive), the history entry is the same record
//   dashboard/sessionLabels/<runId>/<labelId>      + write-once dashboard/sessionLabelHistory/<runId>/<entryId>
//     a label switched on or off for one session, the history entry adds the labelId
// push() is called without a value, only to generate ids. Nothing is ever deleted: a def is archived, a label is
// removed from a session by writing on: false. No set / remove / transactions / onDisconnect; database.rules.json
// refuses anything else (an unknown label, a run that is not in the study data, a bad colour, a forged author or time).
// The client-only limits (≤ 50 defs, ≤ 15 labels per session, names unique ignoring case) are checked by the caller
// with labelDefProblem / assignProblem (src/model/labels.ts), because they need the current data.
import { onValue, push, ref, serverTimestamp, update, type Database } from 'firebase/database';
import {
  isLabelColor, LABEL_DESCRIPTION_MAX, LABEL_ID, LABEL_NAME_MAX, LABEL_NOTE_MAX, normalizeLabelName, parseHistoryList,
  parseLabelAssignHistory, parseLabelDefs, parseSessionLabels, type LabelAssign, type LabelAssignHistory, type LabelDef, type LabelDefInput,
} from '../model/labels.ts';
import { RUN_ID } from './dashboardRecords.ts';

export const LABEL_DEFS_PATH = 'dashboard/labelDefs';
export const LABEL_DEF_HISTORY_PATH = 'dashboard/labelDefHistory';
export const SESSION_LABELS_PATH = 'dashboard/sessionLabels';
export const SESSION_LABEL_HISTORY_PATH = 'dashboard/sessionLabelHistory';

/** The def record written for `input` by `email`; atMs is the server's clock (the rules require `atMs == now`). */
export function labelDefValue(input: LabelDefInput, email: string): Record<string, unknown> {
  const name = normalizeLabelName(input.name);
  if (!name) throw new Error('Give the label a name.');
  if (name.length > LABEL_NAME_MAX) throw new Error(`The name is longer than ${LABEL_NAME_MAX} characters.`);
  if (!isLabelColor(input.color)) throw new Error(`Not a label colour: ${String(input.color)}`);
  if (typeof input.archived !== 'boolean') throw new Error('archived must be true or false.');
  const description = input.description?.trim();
  if (description && description.length > LABEL_DESCRIPTION_MAX) throw new Error(`The description is longer than ${LABEL_DESCRIPTION_MAX} characters.`);
  return { name, color: input.color, archived: input.archived, by: email, atMs: serverTimestamp(), ...(description ? { description } : {}) };
}

/** The assignment record written by `email`: on / off and an optional note. */
export function assignValue(on: boolean, email: string, note?: string): Record<string, unknown> {
  if (typeof on !== 'boolean') throw new Error('on must be true or false.');
  const n = note?.trim();
  if (n && n.length > LABEL_NOTE_MAX) throw new Error(`The note is longer than ${LABEL_NOTE_MAX} characters.`);
  return { on, by: email, atMs: serverTimestamp(), ...(n ? { note: n } : {}) };
}

/** The two paths of one def write, def first. Throws on an unsafe key. */
export function labelDefPaths(labelId: string, entryId: string): [string, string] {
  if (!LABEL_ID.test(labelId)) throw new Error(`Not a valid label id: ${labelId}`);
  if (!LABEL_ID.test(entryId)) throw new Error(`Not a valid history id: ${entryId}`);
  return [`${LABEL_DEFS_PATH}/${labelId}`, `${LABEL_DEF_HISTORY_PATH}/${labelId}/${entryId}`];
}

/** The two paths of one assignment write, assignment first. Throws on an unsafe key. */
export function assignPaths(runId: string, labelId: string, entryId: string): [string, string] {
  if (!RUN_ID.test(runId)) throw new Error(`Not a valid run id: ${runId}`);
  if (!LABEL_ID.test(labelId)) throw new Error(`Not a valid label id: ${labelId}`);
  if (!LABEL_ID.test(entryId)) throw new Error(`Not a valid history id: ${entryId}`);
  return [`${SESSION_LABELS_PATH}/${runId}/${labelId}`, `${SESSION_LABEL_HISTORY_PATH}/${runId}/${entryId}`];
}

/**
 * Creates a def (`labelId` undefined) or replaces def `labelId` as the signed-in `email`. Resolves with the label id
 * once the server accepted it; rejects with the server's error (e.g. PERMISSION_DENIED) otherwise, and then nothing
 * was written.
 */
export async function saveLabelDef(db: Database, labelId: string | undefined, input: LabelDefInput, email: string): Promise<string> {
  if (!email) throw new Error('Sign in to edit labels.');
  const value = labelDefValue(input, email);
  const id = labelId ?? push(ref(db, LABEL_DEFS_PATH)).key;
  if (!id) throw new Error('Could not create a label id.');
  labelDefPaths(id, id);
  const entryId = push(ref(db, `${LABEL_DEF_HISTORY_PATH}/${id}`)).key;
  if (!entryId) throw new Error('Could not create a history id.');
  const [defPath, historyPath] = labelDefPaths(id, entryId);
  await update(ref(db), { [defPath]: value, [historyPath]: value });
  return id;
}

/**
 * Switches label `labelId` on or off for `runId` as the signed-in `email`. Resolves once the server accepted it;
 * rejects with the server's error otherwise, and then nothing was written.
 */
export async function setSessionLabel(db: Database, runId: string, labelId: string, on: boolean, email: string, note?: string): Promise<void> {
  if (!email) throw new Error('Sign in to change labels.');
  const value = assignValue(on, email, note);
  assignPaths(runId, labelId, labelId);
  const entryId = push(ref(db, `${SESSION_LABEL_HISTORY_PATH}/${runId}`)).key;
  if (!entryId) throw new Error('Could not create a history id.');
  const [assignPath, historyPath] = assignPaths(runId, labelId, entryId);
  const entry = { labelId, ...value };
  await update(ref(db), { [assignPath]: value, [historyPath]: entry });
}

/** Live map of every def, keyed by labelId. Malformed records are skipped. */
export function subscribeLabelDefs(db: Database, onDefs: (defs: Map<string, LabelDef>) => void, onError: (err: Error) => void): () => void {
  return onValue(ref(db, LABEL_DEFS_PATH), (snap) => onDefs(parseLabelDefs(snap.val())), onError);
}

/** Live assignments of every run: runId → labelId → record. */
export function subscribeSessionLabels(db: Database, onAssigns: (assigns: Map<string, Map<string, LabelAssign>>) => void, onError: (err: Error) => void): () => void {
  return onValue(ref(db, SESSION_LABELS_PATH), (snap) => onAssigns(parseSessionLabels(snap.val())), onError);
}

/** Live label history of one run, oldest first. */
export function subscribeSessionLabelHistory(db: Database, runId: string, onHistory: (entries: LabelAssignHistory[]) => void, onError: (err: Error) => void): () => void {
  if (!RUN_ID.test(runId)) {
    onHistory([]);
    return () => {};
  }
  return onValue(ref(db, `${SESSION_LABEL_HISTORY_PATH}/${runId}`), (snap) => onHistory(parseHistoryList(snap.val(), parseLabelAssignHistory)), onError);
}
