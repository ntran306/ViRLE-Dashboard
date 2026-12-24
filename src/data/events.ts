// On-demand reads of the schemaVersion 3 top-level nodes (PLAN §15 #7, §15.3 #3): the event log
// `virleEvents/<runId>` and the participant index `virleParticipants/<id>`. One-shot get() per page view, never a
// listener and never part of the live virle/ listener (firebaseSource.ts): a run has ~300 events, and every open tab
// would otherwise stream them. Readers only (database.rules.json); fixtures read the same nodes from the fixture file.

export const EVENTS_PATH = 'virleEvents';
export const PARTICIPANTS_PATH = 'virleParticipants';

/** A run id or a study id as a single path segment (no "/", ".", "#", "$", "[", "]"). */
const safeKey = (k: string): boolean => /^[^/.#$[\]]{1,128}$/.test(k);

/** One node, read once. Also what the backup in Settings reads with (src/model/backup.ts names its nodes). */
export async function readOnce(path: string): Promise<unknown> {
  // import.meta.env inline (not USE_FIXTURES from index.ts): Vite replaces it here, so a firebase build drops this
  // branch and never emits a fixture chunk (check-pages-build.ts).
  if (import.meta.env.VITE_DATA_SOURCE === 'fixture') {
    const { fixtureNode } = await import('./fixtureSource.ts');
    return fixtureNode(import.meta.env.VITE_FIXTURE || 'synthetic-200', path);
  }
  const { readPathOnce } = await import('./eventsFirebase.ts');
  return readPathOnce(path);
}

/** Raw `virleEvents/<runId>` (parse with parseEvents). */
export function loadRunEvents(runId: string): Promise<unknown> {
  if (!safeKey(runId)) return Promise.reject(new Error(`bad run id: ${runId}`));
  return readOnce(`${EVENTS_PATH}/${runId}`);
}

/** Raw `virleParticipants/<participantId>` (parse with parseParticipantIndex). */
export function loadParticipantIndex(participantId: string): Promise<unknown> {
  if (!safeKey(participantId)) return Promise.reject(new Error(`bad participant id: ${participantId}`));
  return readOnce(`${PARTICIPANTS_PATH}/${participantId}`);
}
