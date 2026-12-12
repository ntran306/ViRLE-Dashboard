// Path view V27 (DEV_TASKS D7): how sessions move from scene to scene (one module) or from module to module (M0 → M4).
// Pure: no React, no Firebase. The chart (src/charts/paths.tsx) lays the forward links out with d3-sankey.
//
// Per session, its scene visits in `seq` order (visits of module `unlisted` skipped):
// | Scope          | Step                                              | Counted as                                     |
// |----------------|---------------------------------------------------|------------------------------------------------|
// | module M       | M visit → next visit in M, another scene, later in config order   | forward link scene → scene     |
// | module M       | M visit → next visit in M, a scene earlier in config order        | back link (table only)         |
// | module M       | M visit → next visit is the SAME scene            | repeat on that node (self-loop count, no link) |
// | module M       | M visit → next visit in another module            | link scene → "next module"                     |
// | module M       | M visit is the session's last visit               | link scene → "end" (drop-off / session end)    |
// | `modules`      | consecutive visits in one module collapse into one step; module → module (back when lower), last → "end" |
//
// A link's `moves` = how many times sessions made that step (the Sankey width); `sessions` = distinct runs (n, %).
// Back links never enter the Sankey layout (it must stay acyclic): they show as "↩ n" on their source node and in the
// table. Scenes not in modules.json sort after the configured ones, in first-seen order.
import { moduleDef } from './config.ts';
import type { ModuleId, ModulesConfig, Session } from './types.ts';
import { STUDY_MODULES } from './types.ts';

export type StudyModule = (typeof STUDY_MODULES)[number];
/** One module's scenes, or `modules` = the module-level path M0 → M4 (Overview). */
export type PathScope = StudyModule | 'modules';

/** Sink node ids (scene names and module ids never start with `#`). */
export const PATH_END = '#end';
export const PATH_NEXT = '#next';

export type PathNodeKind = 'scene' | 'module' | 'next' | 'end';
export interface PathNode {
  id: string;                 // scene name, module id, PATH_NEXT or PATH_END
  label: string;
  kind: PathNodeKind;
  /** The module whose colour the node takes (scene and module nodes). */
  module?: ModuleId;
  /** Position in config order (sinks last); forward links always go to a higher order. */
  order: number;
  /** Distinct sessions with a visit here (sinks: sessions arriving). */
  sessions: number;
  /** Visits (scene scope) or stints (module scope); sinks: arrivals. */
  visits: number;
  /** Repeats of the same scene right after itself (the self-loop count) and the sessions that repeated. */
  repeats: number; repeatSessions: number; repeatRunIds: string[];
  /** Steps back to an earlier scene / module from here, and the sessions that made one. */
  back: number; backSessions: number;
}
export type PathLinkKind = 'forward' | 'back';
export interface PathLink {
  source: string; target: string; kind: PathLinkKind;
  moves: number;              // steps made (Sankey width)
  sessions: number;           // distinct runs that made the step
  pct: number;                // sessions / PathLinks.n × 100
  runIds: string[];           // sorted
}
export interface PathLinks {
  scope: PathScope;
  /** Sessions with ≥ 1 visit in scope (the % base). */
  n: number;
  nodes: PathNode[];          // only nodes with a visit or an arrival, by order
  links: PathLink[];          // forward then back, each by source order, then target order
}

const SINK_ORDER = 1e6;

/** Pure: the path counts of `sessions` in `scope`. */
export function pathLinks(sessions: readonly Session[], config: ModulesConfig, scope: PathScope): PathLinks {
  const order = new Map<string, number>();
  if (scope === 'modules') STUDY_MODULES.forEach((m, i) => order.set(m, i));
  else (moduleDef(config, scope)?.scenes ?? []).forEach((sc, i) => order.set(sc, i));
  order.set(PATH_NEXT, SINK_ORDER);
  order.set(PATH_END, SINK_ORDER + 1);
  const orderOf = (id: string): number => {
    let o = order.get(id);
    if (o === undefined) order.set(id, (o = SINK_ORDER / 2 + order.size));
    return o;
  };

  interface NodeAcc { node: PathNode; runs: Set<string>; repeatRuns: Set<string>; backRuns: Set<string> }
  const nodes = new Map<string, NodeAcc>();
  const node = (id: string, kind: PathNodeKind, module?: ModuleId): NodeAcc => {
    let n = nodes.get(id);
    if (!n) {
      const label = id === PATH_END ? 'End of session' : id === PATH_NEXT ? 'Next module' : id;
      n = { node: { id, label, kind, order: orderOf(id), sessions: 0, visits: 0, repeats: 0, repeatSessions: 0, repeatRunIds: [], back: 0, backSessions: 0, ...(module ? { module } : {}) }, runs: new Set(), repeatRuns: new Set(), backRuns: new Set() };
      nodes.set(id, n);
    }
    return n;
  };
  const links = new Map<string, { link: PathLink; runs: Set<string> }>();
  const step = (runId: string, source: string, target: string) => {
    const kind: PathLinkKind = orderOf(target) < orderOf(source) ? 'back' : 'forward';
    const key = `${source}\u0000${target}`;
    let l = links.get(key);
    if (!l) links.set(key, (l = { link: { source, target, kind, moves: 0, sessions: 0, pct: 0, runIds: [] }, runs: new Set() }));
    l.link.moves++;
    l.runs.add(runId);
    if (kind === 'back') { const src = nodes.get(source); if (src) { src.node.back++; src.backRuns.add(runId); } }
    if (target === PATH_END || target === PATH_NEXT) {
      const sink = node(target, target === PATH_END ? 'end' : 'next');
      sink.node.visits++;
      sink.runs.add(runId);
    }
  };

  let n = 0;
  for (const s of sessions) {
    const visits = s.sceneVisits.filter((v) => v.module !== 'unlisted');
    let touched = false;
    if (scope === 'modules') {
      // Collapse consecutive visits in one module into one step.
      const stints: ModuleId[] = [];
      for (const v of visits) if (stints[stints.length - 1] !== v.module) stints.push(v.module);
      stints.forEach((m, i) => {
        touched = true;
        const acc = node(m, 'module', m);
        acc.node.visits++;
        acc.runs.add(s.runId);
        step(s.runId, m, i + 1 < stints.length ? stints[i + 1] : PATH_END);
      });
    } else {
      visits.forEach((v, i) => {
        if (v.module !== scope) return;
        touched = true;
        const acc = node(v.scene, 'scene', scope);
        acc.node.visits++;
        acc.runs.add(s.runId);
        const next = visits[i + 1];
        if (!next) step(s.runId, v.scene, PATH_END);
        else if (next.module !== scope) step(s.runId, v.scene, PATH_NEXT);
        else if (next.scene === v.scene) { acc.node.repeats++; acc.repeatRuns.add(s.runId); }
        else { node(next.scene, 'scene', scope); step(s.runId, v.scene, next.scene); }
      });
    }
    if (touched) n++;
  }

  const pct = (k: number) => (n ? (100 * k) / n : 0);
  const outNodes = [...nodes.values()].map(({ node: nd, runs, repeatRuns, backRuns }) => ({
    ...nd, sessions: runs.size, repeatSessions: repeatRuns.size, repeatRunIds: [...repeatRuns].sort(), backSessions: backRuns.size,
  })).sort((a, b) => a.order - b.order);
  const outLinks = [...links.values()].map(({ link, runs }) => ({
    ...link, sessions: runs.size, pct: pct(runs.size), runIds: [...runs].sort(),
  })).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'forward' ? -1 : 1) || orderOf(a.source) - orderOf(b.source) || orderOf(a.target) - orderOf(b.target));
  return { scope, n, nodes: outNodes, links: outLinks };
}

// ---- Click-through (`/sessions?path=<key>`) and table rows ----------------------------------------------------------

const SEP = '|';
const isScope = (v: string): v is PathScope => v === 'modules' || (STUDY_MODULES as readonly string[]).includes(v);

/** `M1|Masonry Pre-Test|M1 - Start`; source = target = a repeat on that node. */
export const pathKey = (scope: PathScope, source: string, target: string): string => [scope, source, target].join(SEP);

export interface PathHit { scope: PathScope; label: string; runIds: string[] }

/** The runs behind one link (or one node's repeats) of `pathKey`; undefined when the key matches nothing. */
export function findPath(sessions: readonly Session[], config: ModulesConfig, key: string): PathHit | undefined {
  const [scope, source, target, ...rest] = key.split(SEP);
  if (rest.length || !scope || !source || !target || !isScope(scope)) return undefined;
  const p = pathLinks(sessions, config, scope);
  const label = (id: string) => p.nodes.find((x) => x.id === id)?.label ?? id;
  if (source === target) {
    const nd = p.nodes.find((x) => x.id === source);
    return nd?.repeats ? { scope, label: `${nd.label} repeated`, runIds: nd.repeatRunIds } : undefined;
  }
  const link = p.links.find((l) => l.source === source && l.target === target);
  return link ? { scope, label: `${label(source)} → ${label(target)}`, runIds: link.runIds } : undefined;
}

export type PathRowKind = 'next scene' | 'next module' | 'back' | 'repeat' | 'end';
export interface PathRow { key: string; from: string; to: string; kind: PathRowKind; sessions: number; pct: number; moves: number }

/** Table view + CSV of V27: every link (forward and back) and every node's repeats. */
export function pathRows(p: PathLinks): PathRow[] {
  const label = (id: string) => p.nodes.find((x) => x.id === id)?.label ?? id;
  const pct = (k: number) => (p.n ? (100 * k) / p.n : 0);
  const rows: PathRow[] = p.links.map((l) => ({
    key: pathKey(p.scope, l.source, l.target), from: label(l.source), to: label(l.target),
    kind: l.kind === 'back' ? 'back' : l.target === PATH_END ? 'end' : l.target === PATH_NEXT || p.scope === 'modules' ? 'next module' : 'next scene',
    sessions: l.sessions, pct: l.pct, moves: l.moves,
  }));
  for (const nd of p.nodes) {
    if (nd.repeats) rows.push({ key: pathKey(p.scope, nd.id, nd.id), from: nd.label, to: nd.label, kind: 'repeat', sessions: nd.repeatSessions, pct: pct(nd.repeatSessions), moves: nd.repeats });
  }
  return rows;
}
