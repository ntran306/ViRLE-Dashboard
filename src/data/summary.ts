// The aggregate summary for viewers (D5). One of the writing files listed in src/data/readOnly.test.ts; it writes ONLY
//   dashboard/summary/latest               { by, atMs, dashboardVersion, rulesVersion, schema: 1, json }  (replaced)
//   dashboard/summaryHistory/<pushId>      the same record, write-once
// in one root update(). push() is called without a value, only to generate the history id. Nothing is deleted.
// `json` is src/model/summary.ts summaryJson(): aggregates only, small cells suppressed, ≤ 200,000 characters.
// Viewers (dashboardViewers/) can read these two nodes and nothing else (database.rules.json).
// No set / remove / transactions / onDisconnect; the rules refuse anything else.
import { onValue, push, ref, serverTimestamp, update, type Database } from 'firebase/database';
import { parseSummaryJson, SUMMARY_JSON_MAX, SUMMARY_SCHEMA, type SummaryBody } from '../model/summary.ts';
import { PUSH_ID } from './dashboardRecords.ts';

export const SUMMARY_PATH = 'dashboard/summary';
export const SUMMARY_HISTORY_PATH = 'dashboard/summaryHistory';
export const SUMMARY_VERSION_MAX = 100;

export interface SummaryInput { dashboardVersion: string; rulesVersion: string; json: string }

/** A published summary as read back. */
export interface PublishedSummary { by: string; atMs: number; dashboardVersion: string; rulesVersion: string; body: SummaryBody }

/** The record written for `input` by `email`. Throws on anything the rules would refuse. */
export function summaryValue(input: SummaryInput, email: string): Record<string, unknown> {
  const dashboardVersion = input.dashboardVersion.trim();
  const rulesVersion = input.rulesVersion.trim();
  for (const [what, v] of [['dashboard version', dashboardVersion], ['rules version', rulesVersion]] as const) {
    if (!v || v.length > SUMMARY_VERSION_MAX) throw new Error(`The ${what} must be 1–${SUMMARY_VERSION_MAX} characters.`);
  }
  if (!parseSummaryJson(input.json)) throw new Error('Not a summary (schema 1).');
  if (input.json.length > SUMMARY_JSON_MAX) throw new Error(`The summary has ${input.json.length.toLocaleString('en-US')} characters; the limit is ${SUMMARY_JSON_MAX.toLocaleString('en-US')}.`);
  return { by: email, atMs: serverTimestamp(), dashboardVersion, rulesVersion, schema: SUMMARY_SCHEMA, json: input.json };
}

/** The two paths of a publish: latest and the history entry. Throws on an unsafe key. */
export function summaryPaths(entryId: string): [string, string] {
  if (!PUSH_ID.test(entryId)) throw new Error(`Not a valid history id: ${entryId}`);
  return [`${SUMMARY_PATH}/latest`, `${SUMMARY_HISTORY_PATH}/${entryId}`];
}

/** Publishes the summary as the signed-in `email`. Resolves with the history id once the server accepted it. */
export async function writeSummary(db: Database, input: SummaryInput, email: string): Promise<string> {
  if (!email) throw new Error('Sign in to publish the summary.');
  const value = summaryValue(input, email);
  const entryId = push(ref(db, SUMMARY_HISTORY_PATH)).key;
  if (!entryId) throw new Error('Could not create a history id.');
  const [latestPath, historyPath] = summaryPaths(entryId);
  await update(ref(db), { [latestPath]: value, [historyPath]: value });
  return entryId;
}

/** Parses a stored record; null when it isn't a schema-1 summary. */
export function parsePublishedSummary(v: unknown): PublishedSummary | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.by !== 'string' || typeof r.atMs !== 'number' || typeof r.dashboardVersion !== 'string' || typeof r.rulesVersion !== 'string' || r.schema !== SUMMARY_SCHEMA) return null;
  const body = parseSummaryJson(r.json);
  return body ? { by: r.by, atMs: r.atMs, dashboardVersion: r.dashboardVersion, rulesVersion: r.rulesVersion, body } : null;
}

/** Live latest summary (null = none published yet, or not a valid record). Readers and viewers may read it. */
export function subscribeSummary(db: Database, onSummary: (s: PublishedSummary | null) => void, onError: (err: Error) => void): () => void {
  return onValue(ref(db, `${SUMMARY_PATH}/latest`), (snap) => onSummary(parsePublishedSummary(snap.val())), onError);
}
