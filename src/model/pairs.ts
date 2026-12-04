// Pre/post question pairing (PLAN.md §5a.8). Used by normalize (W_UNPAIRED_QUESTION) and aggregate (V10).
import type { ModuleId, ModulesConfig, Phase } from './types.ts';
import { MODULE_IDS } from './types.ts';

export interface QuestionMeta { questionId: string; module: ModuleId; phase: Phase }
export interface QuestionPair { module: ModuleId; pairKey: string; preId: string; postId: string }

/** `^(?<prefix>.*?)(pre|post)(?<n>\d+)_(?<topic>.*)` → pairKey = prefix + n; topic = the rest of the id. */
const AUTO_PAIR = /^(?<prefix>.*?)(?<side>pre|post)(?<n>\d+)_(?<topic>.*)$/;

export function autoPairKey(questionId: string): { pairKey: string; side: 'pre' | 'post' } | null {
  const m = AUTO_PAIR.exec(questionId);
  if (!m?.groups) return null;
  return { pairKey: `${m.groups.prefix}${m.groups.n}`, side: m.groups.side === 'pre' ? 'pre' : 'post' };
}

/** The topic part of an auto-pairable id: `m2_pre1_lower_back_sensor` → `lower_back_sensor`; null otherwise. */
export function autoPairTopic(questionId: string): string | null {
  return AUTO_PAIR.exec(questionId)?.groups?.topic ?? null;
}

const moduleRank = (m: ModuleId): number => MODULE_IDS.indexOf(m);
const natural = new Intl.Collator('en', { numeric: true }).compare;

/**
 * Pairs pre and post questions. Explicit `config.questionPairs` win (when both ids occur); the rest are
 * auto-paired inside one module by id pattern, only when exactly one pre and one post share a pairKey.
 * With `config.pairRequiresSameTopic`, an auto pair whose topics differ (`m2_pre1_a` vs `m2_post1_b`) goes to
 * `differentTopic` instead: not compared, and not reported as unpaired either.
 * `unpaired` = every pre/post question left without a partner.
 */
export function pairQuestions(questions: QuestionMeta[], config: ModulesConfig): { pairs: QuestionPair[]; unpaired: QuestionMeta[]; differentTopic: QuestionPair[] } {
  const byId = new Map<string, QuestionMeta>();
  for (const q of questions) if ((q.phase === 'pre' || q.phase === 'post') && !byId.has(q.questionId)) byId.set(q.questionId, q);

  const pairs: QuestionPair[] = [];
  const used = new Set<string>();

  for (const p of config.questionPairs) {
    const pre = byId.get(p.pre);
    const post = byId.get(p.post);
    if (!pre || !post || used.has(p.pre) || used.has(p.post)) continue;
    pairs.push({ module: p.module, pairKey: autoPairKey(p.pre)?.pairKey ?? `${p.pre}~${p.post}`, preId: p.pre, postId: p.post });
    used.add(p.pre);
    used.add(p.post);
  }

  const groups = new Map<string, { module: ModuleId; pairKey: string; pre: string[]; post: string[] }>();
  for (const q of byId.values()) {
    if (used.has(q.questionId)) continue;
    const k = autoPairKey(q.questionId);
    if (!k) continue;
    const gk = `${q.module}\u0000${k.pairKey}`;
    let g = groups.get(gk);
    if (!g) groups.set(gk, (g = { module: q.module, pairKey: k.pairKey, pre: [], post: [] }));
    g[k.side].push(q.questionId);
  }
  const differentTopic: QuestionPair[] = [];
  for (const g of groups.values()) {
    if (g.pre.length !== 1 || g.post.length !== 1) continue;
    const pair = { module: g.module, pairKey: g.pairKey, preId: g.pre[0], postId: g.post[0] };
    const sameTopic = autoPairTopic(pair.preId) === autoPairTopic(pair.postId);
    (config.pairRequiresSameTopic && !sameTopic ? differentTopic : pairs).push(pair);
    used.add(g.pre[0]);
    used.add(g.post[0]);
  }

  const byKey = (a: QuestionPair, b: QuestionPair) => moduleRank(a.module) - moduleRank(b.module) || natural(a.pairKey, b.pairKey);
  pairs.sort(byKey);
  differentTopic.sort(byKey);
  const unpaired = [...byId.values()]
    .filter((q) => !used.has(q.questionId))
    .sort((a, b) => moduleRank(a.module) - moduleRank(b.module) || natural(a.questionId, b.questionId));
  return { pairs, unpaired, differentTopic };
}
