// Frozen datasets (C5). One of the writing files listed in src/data/readOnly.test.ts; it writes ONLY frozen records:
//   dashboard/frozen/<YYYY-MM-DD>_<pushId>   a write-once { by, atMs, dashboardVersion, rulesVersion, rawSha256,
//                                            analysisCsv }
// in one root update(). push() is called without a value, only to generate the id. A frozen record is never edited or
// deleted. The raw JSON is not copied (it can't be deleted anyway); rawSha256 proves which snapshot was used.
// No set / remove / transactions / onDisconnect; database.rules.json refuses anything else.
import { onValue, push, ref, serverTimestamp, update, type Database } from 'firebase/database';
import {
  FROZEN_CSV_MAX, FROZEN_ID, FROZEN_VERSION_MAX, parseFrozenList, PUSH_ID, SHA256_HEX, type Frozen,
} from './dashboardRecords.ts';

export const FROZEN_PATH = 'dashboard/frozen';

export interface FreezeInput {
  dashboardVersion: string;
  rulesVersion: string;
  rawSha256: string;
  analysisCsv: string;
}

/** The record written for `input` by `email`. Throws on anything the rules would refuse. */
export function frozenValue(input: FreezeInput, email: string): Record<string, unknown> {
  const dashboardVersion = input.dashboardVersion.trim();
  const rulesVersion = input.rulesVersion.trim();
  for (const [what, v] of [['dashboard version', dashboardVersion], ['rules version', rulesVersion]] as const) {
    if (!v || v.length > FROZEN_VERSION_MAX) throw new Error(`The ${what} must be 1–${FROZEN_VERSION_MAX} characters.`);
  }
  if (!SHA256_HEX.test(input.rawSha256)) throw new Error('rawSha256 must be 64 lower-case hex digits.');
  const csv = input.analysisCsv;
  if (!csv) throw new Error('The analysis CSV is empty.');
  if (csv.length > FROZEN_CSV_MAX) throw new Error(`The analysis CSV has ${csv.length.toLocaleString('en-US')} characters; the limit is ${FROZEN_CSV_MAX.toLocaleString('en-US')}.`);
  return { by: email, atMs: serverTimestamp(), dashboardVersion, rulesVersion, rawSha256: input.rawSha256, analysisCsv: csv };
}

/** `<YYYY-MM-DD>_<pushId>`, the date in local time (the day the lab froze it). */
export function frozenId(date: Date, key: string): string {
  const ymd = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `${ymd}_${key}`;
}

/** The one path of a freeze. Throws on an unsafe id. */
export function frozenPaths(id: string): [string] {
  if (!FROZEN_ID.test(id)) throw new Error(`Not a valid frozen dataset id: ${id}`);
  return [`${FROZEN_PATH}/${id}`];
}

/**
 * Freezes the analysis as the signed-in `email`. Resolves with the new id once the server accepted it; rejects with
 * the server's error otherwise, and then nothing was written.
 */
export async function writeFrozen(db: Database, input: FreezeInput, email: string, now: Date = new Date()): Promise<string> {
  if (!email) throw new Error('Sign in to freeze a dataset.');
  const value = frozenValue(input, email);
  const key = push(ref(db, FROZEN_PATH)).key;
  if (!key || !PUSH_ID.test(key)) throw new Error('Could not create a frozen dataset id.');
  const id = frozenId(now, key);
  const [frozenPath] = frozenPaths(id);
  await update(ref(db), { [frozenPath]: value });
  return id;
}

/** Live list of frozen datasets, newest first (each with its CSV, ≈ 100 KB). */
export function subscribeFrozen(db: Database, onFrozen: (list: Frozen[]) => void, onError: (err: Error) => void): () => void {
  return onValue(ref(db, FROZEN_PATH), (snap) => onFrozen(parseFrozenList(snap.val())), onError);
}

/** SHA-256 of `text` (UTF-8) as 64 lower-case hex digits, for rawSha256. Uses Web Crypto (browsers, Node ≥ 19). */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
