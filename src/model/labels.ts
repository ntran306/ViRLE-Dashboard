// Custom session labels (PLAN.md §14): free-form tags the team attaches to sessions, next to the built-in Study / Dev
// trial label. Pure: record shapes and parsers, the client limits, which chips a session shows, the label filter and
// its URL form. No React, no Firebase; the writer is src/data/labels.ts and database.rules.json enforces the field
// types and lengths on the server.
//
// Labels are tags and filters only: they never change a session's status, its study / dev-trial classification or
// any count. A filter on labels narrows the sessions in view like every other global filter.
//
//   dashboard/labelDefs/<labelId>                    LabelDef (labelId = push id, stable across renames)
//   dashboard/labelDefHistory/<labelId>/<pushId>     LabelDef snapshot, write-once
//   dashboard/sessionLabels/<runId>/<labelId>        LabelAssign (on / off, never deleted)
//   dashboard/sessionLabelHistory/<runId>/<pushId>   LabelAssignHistory, write-once

/** The 8 palette tokens a label can use (the rules' enum, in the colour picker's order). */
export const LABEL_COLORS = ['slate', 'blue', 'teal', 'green', 'amber', 'orange', 'red', 'purple'] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

export const LABEL_NAME_MAX = 40;
export const LABEL_DESCRIPTION_MAX = 200;
export const LABEL_NOTE_MAX = 200;
/** Client limit: label defs in all, archived ones included (the rules can't count children). */
export const MAX_LABEL_DEFS = 50;
/** Client limit: labels switched on for one session. */
export const MAX_LABELS_PER_SESSION = 15;
/** A push id as the SDK makes it; the rules require it for def keys and history keys. */
export const LABEL_ID = /^[-A-Za-z0-9_]{20}$/;

export interface LabelDef {
  /** 1–40 characters, trimmed, unique ignoring case (checked by the client). */
  name: string;
  color: LabelColor;
  /** ≤ 200 characters. */
  description?: string;
  /** Hidden from pickers; sessions that have it still show it, greyed. */
  archived: boolean;
  /** Last editor (auth email) and server time of the last edit. */
  by: string;
  atMs: number;
}

export interface LabelAssign {
  /** false = removed from the session (never deleted, so the history stays). */
  on: boolean;
  by: string;
  atMs: number;
  /** ≤ 200 characters. */
  note?: string;
}

export interface LabelAssignHistory extends LabelAssign { labelId: string }

export type LabelDefs = ReadonlyMap<string, LabelDef>;
/** runId → labelId → assignment. */
export type SessionLabels = ReadonlyMap<string, ReadonlyMap<string, LabelAssign>>;
/** Everything the views need, as loaded from dashboard/. */
export interface LabelData { defs: LabelDefs; assigns: SessionLabels }

export const isLabelColor = (v: unknown): v is LabelColor => typeof v === 'string' && (LABEL_COLORS as readonly string[]).includes(v);
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

// ---- Parsers (malformed records are skipped, never thrown) ---------------------------------------------------------

export function parseLabelDef(v: unknown): LabelDef | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.name !== 'string' || !r.name.trim() || !isLabelColor(r.color) || typeof r.archived !== 'boolean') return null;
  if (typeof r.by !== 'string' || !isTime(r.atMs)) return null;
  const description = typeof r.description === 'string' && r.description.trim() ? r.description : undefined;
  return { name: r.name, color: r.color, archived: r.archived, by: r.by, atMs: r.atMs, ...(description ? { description } : {}) };
}

/** dashboard/labelDefs, keyed by labelId (keys that are not push ids are skipped). */
export function parseLabelDefs(raw: unknown): Map<string, LabelDef> {
  const out = new Map<string, LabelDef>();
  if (raw && typeof raw === 'object') {
    for (const [id, v] of Object.entries(raw)) {
      const d = LABEL_ID.test(id) ? parseLabelDef(v) : null;
      if (d) out.set(id, d);
    }
  }
  return out;
}

export function parseLabelAssign(v: unknown): LabelAssign | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.on !== 'boolean' || typeof r.by !== 'string' || !isTime(r.atMs)) return null;
  return { on: r.on, by: r.by, atMs: r.atMs, ...(typeof r.note === 'string' && r.note ? { note: r.note } : {}) };
}

/** dashboard/sessionLabels: runId → labelId → assignment; runs with no valid entry are left out. */
export function parseSessionLabels(raw: unknown): Map<string, Map<string, LabelAssign>> {
  const out = new Map<string, Map<string, LabelAssign>>();
  if (raw && typeof raw === 'object') {
    for (const [runId, byLabel] of Object.entries(raw)) {
      if (!byLabel || typeof byLabel !== 'object') continue;
      const m = new Map<string, LabelAssign>();
      for (const [labelId, v] of Object.entries(byLabel)) {
        const a = LABEL_ID.test(labelId) ? parseLabelAssign(v) : null;
        if (a) m.set(labelId, a);
      }
      if (m.size) out.set(runId, m);
    }
  }
  return out;
}

/** dashboard/sessionLabelHistory/<runId> or labelDefHistory/<labelId>: entries oldest first (push ids sort by time). */
export function parseHistoryList<T>(raw: unknown, parse: (v: unknown) => T | null): T[] {
  if (!raw || typeof raw !== 'object') return [];
  return Object.keys(raw).sort().flatMap((k) => {
    const e = parse((raw as Record<string, unknown>)[k]);
    return e ? [e] : [];
  });
}

export function parseLabelAssignHistory(v: unknown): LabelAssignHistory | null {
  const a = parseLabelAssign(v);
  const labelId = v && typeof v === 'object' ? (v as Record<string, unknown>).labelId : undefined;
  return a && typeof labelId === 'string' && LABEL_ID.test(labelId) ? { labelId, ...a } : null;
}

// ---- Names, limits and what may be written -------------------------------------------------------------------------

/** The name as stored: trimmed, inner runs of whitespace collapsed to one space. */
export const normalizeLabelName = (name: string): string => name.trim().replace(/\s+/g, ' ');
const nameKey = (name: string): string => normalizeLabelName(name).toLocaleLowerCase();

/** The def whose name equals `name` ignoring case (archived ones too), other than `exceptId`. */
export function findLabelByName(defs: LabelDefs, name: string, exceptId?: string): [string, LabelDef] | undefined {
  const key = nameKey(name);
  for (const [id, d] of defs) if (id !== exceptId && nameKey(d.name) === key) return [id, d];
  return undefined;
}

/** Why `name` can't be saved for the def `exceptId` (undefined = a new def), or null when it can. */
export function labelNameProblem(name: string, defs: LabelDefs, exceptId?: string): string | null {
  const n = normalizeLabelName(name);
  if (!n) return 'Give the label a name.';
  if (n.length > LABEL_NAME_MAX) return `The name is longer than ${LABEL_NAME_MAX} characters.`;
  const dup = findLabelByName(defs, n, exceptId);
  if (dup) return `A label named “${dup[1].name}” already exists${dup[1].archived ? ' (archived: unarchive it in Settings)' : ''}.`;
  return null;
}

export interface LabelDefInput { name: string; color: LabelColor; description?: string; archived: boolean }

/** Why `input` can't be saved as def `id` (undefined = create), or null when it can. */
export function labelDefProblem(input: LabelDefInput, defs: LabelDefs, id?: string): string | null {
  if (id === undefined && defs.size >= MAX_LABEL_DEFS) return `There are already ${MAX_LABEL_DEFS} labels (archived ones count), the most the dashboard keeps.`;
  if (id !== undefined && !defs.has(id)) return 'That label no longer exists.';
  const nameWhy = labelNameProblem(input.name, defs, id);
  if (nameWhy) return nameWhy;
  if (!isLabelColor(input.color)) return 'Pick one of the 8 colours.';
  if ((input.description?.trim().length ?? 0) > LABEL_DESCRIPTION_MAX) return `The description is longer than ${LABEL_DESCRIPTION_MAX} characters.`;
  return null;
}

/** Label ids switched on for `runId` whose def exists (archived included), in no particular order. */
export function activeLabelIds(runId: string, data: LabelData): string[] {
  const m = data.assigns.get(runId);
  if (!m) return [];
  const out: string[] = [];
  for (const [id, a] of m) if (a.on && data.defs.has(id)) out.push(id);
  return out;
}

/** Why `labelId` can't be switched to `on` for `runId`, or null when it can. Switching off is always allowed. */
export function assignProblem(runId: string, labelId: string, on: boolean, data: LabelData): string | null {
  const def = data.defs.get(labelId);
  if (!def) return 'That label no longer exists.';
  if (!on) return null;
  if (def.archived) return `“${def.name}” is archived: unarchive it in Settings first.`;
  const active = activeLabelIds(runId, data);
  if (active.includes(labelId)) return null;
  if (active.length >= MAX_LABELS_PER_SESSION) return `A session can have at most ${MAX_LABELS_PER_SESSION} labels.`;
  return null;
}

// ---- What sessions show --------------------------------------------------------------------------------------------

export interface LabelChip {
  id: string;
  name: string;
  color: LabelColor;
  description?: string;
  /** Shown greyed. */
  archived: boolean;
  /** Who switched it on, and when. */
  by: string;
  atMs: number;
  note?: string;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });

/** The chips of one session: defs that exist and are on, live ones first, each group by name. */
export function sessionLabelChips(runId: string, data: LabelData): LabelChip[] {
  const m = data.assigns.get(runId);
  if (!m) return [];
  const out: LabelChip[] = [];
  for (const [id, a] of m) {
    const d = data.defs.get(id);
    if (!a.on || !d) continue;
    out.push({
      id, name: d.name, color: d.color, archived: d.archived, by: a.by, atMs: a.atMs,
      ...(d.description ? { description: d.description } : {}), ...(a.note ? { note: a.note } : {}),
    });
  }
  return out.sort((a, b) => Number(a.archived) - Number(b.archived) || byName(a, b));
}

/** Sessions using each label (switched on), keyed by labelId; every def is present (0 when unused). */
export function labelUsage(data: LabelData, runIds?: Iterable<string>): Map<string, number> {
  const out = new Map<string, number>([...data.defs.keys()].map((id) => [id, 0]));
  const runs = runIds ? [...runIds] : [...data.assigns.keys()];
  for (const runId of runs) {
    for (const id of activeLabelIds(runId, data)) out.set(id, (out.get(id) ?? 0) + 1);
  }
  return out;
}

export interface LabelOption { id: string; def: LabelDef }

/**
 * The labels a picker offers: every live def, plus archived ones a session in `runIdsInView` has or that are in
 * `keep` (e.g. already selected in a filter), sorted by name.
 */
export function pickerLabels(data: LabelData, runIdsInView: Iterable<string>, keep: Iterable<string> = []): LabelOption[] {
  const show = new Set(keep);
  for (const runId of runIdsInView) for (const id of activeLabelIds(runId, data)) show.add(id);
  const out: LabelOption[] = [];
  for (const [id, def] of data.defs) if (!def.archived || show.has(id)) out.push({ id, def });
  return out.sort((a, b) => Number(a.def.archived) - Number(b.def.archived) || byName(a.def, b.def));
}

/** Options whose name contains `query` (ignoring case), names starting with it first; all of them for "". */
export function searchLabels(options: readonly LabelOption[], query: string): LabelOption[] {
  const q = nameKey(query);
  if (!q) return [...options];
  const hits = options.filter((o) => nameKey(o.def.name).includes(q));
  return hits.sort((a, b) => Number(!nameKey(a.def.name).startsWith(q)) - Number(!nameKey(b.def.name).startsWith(q)));
}

// ---- The label filter (global, in the URL: ?labels=<id,id>&nolabels=<id>) ------------------------------------------

export interface LabelFilter {
  /** Keep sessions with at least one of these on. Empty = no condition. */
  anyOf: string[];
  /** Drop sessions with any of these on. */
  noneOf: string[];
}

export const NO_LABEL_FILTER: LabelFilter = { anyOf: [], noneOf: [] };
export const LABEL_FILTER_KEYS = ['labels', 'nolabels'] as const;

export const hasLabelFilter = (f: LabelFilter | undefined): boolean => Boolean(f && (f.anyOf.length || f.noneOf.length));

function idList(v: string | null): string[] {
  if (!v) return [];
  return [...new Set(v.split(',').map((x) => x.trim()).filter((x) => LABEL_ID.test(x)))];
}

/** `labels=<id,id>` and `nolabels=<id>`; ids that are not push ids are dropped. */
export function parseLabelFilter(search: string | URLSearchParams): LabelFilter {
  const p = typeof search === 'string' ? new URLSearchParams(search) : search;
  return { anyOf: idList(p.get('labels')), noneOf: idList(p.get('nolabels')) };
}

/** The URL params of `f` (none for an empty filter). */
export function labelFilterParams(f: LabelFilter | undefined): [string, string][] {
  const out: [string, string][] = [];
  if (f?.anyOf.length) out.push(['labels', f.anyOf.join(',')]);
  if (f?.noneOf.length) out.push(['nolabels', f.noneOf.join(',')]);
  return out;
}

/** True when the session with these label ids on passes `f`: any of = has one of them; none-of = has none of them. */
export function matchesLabelFilter(on: ReadonlySet<string>, f: LabelFilter): boolean {
  if (f.anyOf.length && !f.anyOf.some((id) => on.has(id))) return false;
  for (const id of f.noneOf) if (on.has(id)) return false;
  return true;
}

/** `sessions` passing `f` (the same array when there is no filter). */
export function applyLabelFilter<S extends { runId: string }>(sessions: readonly S[], f: LabelFilter | undefined, data: LabelData): S[] {
  if (!f || !hasLabelFilter(f)) return sessions as S[];
  return sessions.filter((s) => matchesLabelFilter(new Set(activeLabelIds(s.runId, data)), f));
}

/** A label's name for captions and CSVs; an unknown id reads "unknown label". */
export const labelName = (id: string, defs: LabelDefs): string => defs.get(id)?.name ?? 'unknown label';

/** "labels: any of Pilot, Retest · none of Excluded" for PNG captions and the filter row; "" with no filter. */
export function describeLabelFilter(f: LabelFilter | undefined, defs: LabelDefs): string {
  if (!f || !hasLabelFilter(f)) return '';
  const parts: string[] = [];
  if (f.anyOf.length) parts.push(`any of ${f.anyOf.map((id) => labelName(id, defs)).join(', ')}`);
  if (f.noneOf.length) parts.push(`none of ${f.noneOf.map((id) => labelName(id, defs)).join(', ')}`);
  return `labels: ${parts.join(' · ')}`;
}
