// V27 path counts (paths.ts, DEV_TASKS D7): repeats, drop-off, moved_on, back steps, the old and new M4 layouts.
import { describe, expect, it } from 'vitest';
import { rawVirle, type RowIn, type RunIn } from '../test/fixtures.ts';
import { defaultConfig } from './config.ts';
import { normalize } from './normalize.ts';
import { findPath, PATH_END, PATH_NEXT, pathKey, pathLinks, pathRows, type PathLinks } from './paths.ts';
import type { Session } from './types.ts';

const T0 = Date.UTC(2026, 11, 1, 15);
const NOW = T0 + 30 * 86_400_000;

/** One run visiting `scenes` in order: `[module, scene]` pairs, a minute apart. */
function run(runId: string, scenes: [string, string][], extra?: Partial<RunIn>): RunIn {
  const rows: RowIn[] = scenes.map(([module, scene], i) => ({
    seq: i + 1, module, scene, startedAtMs: T0 + i * 60_000, endedAtMs: T0 + i * 60_000 + 50_000, durationSec: 50,
  }));
  return { runId, participantId: `User${runId}`, status: 'quit_early', startedAtMs: T0, endedAtMs: T0 + scenes.length * 60_000, rows, ...extra };
}
const sessionsOf = (...runs: RunIn[]): Session[] => normalize(rawVirle(...runs), defaultConfig, NOW).sessions;
const link = (p: PathLinks, source: string, target: string) => p.links.find((l) => l.source === source && l.target === target);
const node = (p: PathLinks, id: string) => p.nodes.find((n) => n.id === id);

const M1_FULL: [string, string][] = [
  ['M0', 'Introduction'], ['M1', 'Masonry Pre-Test'], ['M1', 'M1 - Start'], ['M1', 'Masonry'],
  ['M1', 'M1 - ExoskeletonLearning'], ['M1', 'Drywall Post Test'], ['M2', 'M2 - PreQuestion1'],
];

describe('pathLinks, one module', () => {
  it('links the scenes in order and sends the last M1 scene to "next module"', () => {
    const p = pathLinks(sessionsOf(run('1', M1_FULL)), defaultConfig, 'M1');
    expect(p.n).toBe(1);
    expect(p.nodes.map((n) => n.id)).toEqual(['Masonry Pre-Test', 'M1 - Start', 'Masonry', 'M1 - ExoskeletonLearning', 'Drywall Post Test', PATH_NEXT]);
    expect(p.links.map((l) => [l.source, l.target, l.kind, l.moves])).toEqual([
      ['Masonry Pre-Test', 'M1 - Start', 'forward', 1],
      ['M1 - Start', 'Masonry', 'forward', 1],
      ['Masonry', 'M1 - ExoskeletonLearning', 'forward', 1],
      ['M1 - ExoskeletonLearning', 'Drywall Post Test', 'forward', 1],
      ['Drywall Post Test', PATH_NEXT, 'forward', 1],
    ]);
    // Visits outside the module (Introduction before, M2 after) are not nodes of M1.
    expect(node(p, 'Introduction')).toBeUndefined();
    expect(node(p, PATH_END)).toBeUndefined();
  });

  it('counts a repeat of the same scene on the node, never as a link', () => {
    const p = pathLinks(sessionsOf(run('1', [
      ['M1', 'Masonry Pre-Test'], ['M1', 'M1 - Start'], ['M1', 'M1 - ExoskeletonLearning'], ['M1', 'M1 - ExoskeletonLearning'],
      ['M1', 'M1 - ExoskeletonLearning'], ['M1', 'Drywall Post Test'],
    ])), defaultConfig, 'M1');
    const exo = node(p, 'M1 - ExoskeletonLearning');
    expect(exo).toMatchObject({ visits: 3, sessions: 1, repeats: 2, repeatSessions: 1, repeatRunIds: ['1'] });
    expect(p.links.some((l) => l.source === l.target)).toBe(false);
    expect(link(p, 'M1 - ExoskeletonLearning', 'Drywall Post Test')?.moves).toBe(1);
    expect(link(p, 'Drywall Post Test', PATH_END)?.moves).toBe(1);
    const row = pathRows(p).find((r) => r.kind === 'repeat');
    expect(row).toMatchObject({ from: 'M1 - ExoskeletonLearning', to: 'M1 - ExoskeletonLearning', moves: 2, sessions: 1, pct: 100 });
    expect(findPath(sessionsOf(run('1', [['M1', 'Masonry'], ['M1', 'Masonry']])), defaultConfig, pathKey('M1', 'Masonry', 'Masonry'))?.runIds).toEqual(['1']);
  });

  it('sends a drop-off (the session\'s last visit) into "end"', () => {
    const p = pathLinks(sessionsOf(
      run('a', [['M1', 'Masonry Pre-Test'], ['M1', 'M1 - Start']]),
      run('b', [['M1', 'Masonry Pre-Test'], ['M1', 'M1 - Start'], ['M1', 'Electrician']]),
    ), defaultConfig, 'M1');
    expect(p.n).toBe(2);
    expect(link(p, 'Masonry Pre-Test', 'M1 - Start')).toMatchObject({ moves: 2, sessions: 2, pct: 100, runIds: ['a', 'b'] });
    expect(link(p, 'M1 - Start', PATH_END)).toMatchObject({ sessions: 1, pct: 50, runIds: ['a'] });
    expect(link(p, 'Electrician', PATH_END)).toMatchObject({ sessions: 1, runIds: ['b'] });
    expect(node(p, PATH_END)).toMatchObject({ kind: 'end', sessions: 2, visits: 2, label: 'End of session' });
  });

  it('moved_on (B5): Exo lab left unfinished, then M2 → "next module", not "end"', () => {
    const sessions = sessionsOf(run('16', [
      ['M1', 'Masonry Pre-Test'], ['M1', 'M1 - Start'], ['M1', 'Drywall'], ['M1', 'M1 - ExoskeletonLearning'],
      ['M2', 'M2 - PreQuestion1'], ['M2', 'M2 - PreQuestion2'],
    ]));
    expect(sessions[0].modules.M1?.state).toBe('moved_on');
    const p = pathLinks(sessions, defaultConfig, 'M1');
    expect(link(p, 'M1 - ExoskeletonLearning', PATH_NEXT)).toMatchObject({ sessions: 1, runIds: ['16'] });
    expect(node(p, PATH_END)).toBeUndefined();
    expect(link(pathLinks(sessions, defaultConfig, 'M2'), 'M2 - PreQuestion2', PATH_END)?.sessions).toBe(1);
  });

  it('keeps a step back to an earlier scene out of the forward links (acyclic) and counts it on the node', () => {
    const p = pathLinks(sessionsOf(run('1', [
      ['M1', 'M1 - Start'], ['M1', 'Masonry'], ['M1', 'M1 - Start'], ['M1', 'Electrician'],
    ])), defaultConfig, 'M1');
    expect(link(p, 'Masonry', 'M1 - Start')).toMatchObject({ kind: 'back', moves: 1 });
    expect(node(p, 'Masonry')).toMatchObject({ back: 1, backSessions: 1 });
    expect(link(p, 'M1 - Start', 'Masonry')?.kind).toBe('forward');
    expect(link(p, 'M1 - Start', 'Electrician')?.kind).toBe('forward');
    // Forward links only ever go to a higher order (what d3-sankey needs).
    const order = new Map(p.nodes.map((n) => [n.id, n.order]));
    for (const l of p.links.filter((x) => x.kind === 'forward')) expect(order.get(l.target)!).toBeGreaterThan(order.get(l.source)!);
    expect(p.links.at(-1)?.kind).toBe('back');
    expect(pathRows(p).find((r) => r.kind === 'back')).toMatchObject({ from: 'Masonry', to: 'M1 - Start' });
  });

  it('M4 old layout (Social → Ethical) and new layout (Pre → one branch → Post) side by side', () => {
    const old = sessionsOf(run('old', [['M4', 'SocialIssues'], ['M4', 'EthicalIssues']]));
    expect(old[0].modules.M4?.version).toBe('old');
    const po = pathLinks(old, defaultConfig, 'M4');
    expect(po.nodes.map((n) => n.id)).toEqual(['SocialIssues', 'EthicalIssues', PATH_END]);
    expect(po.links.map((l) => [l.source, l.target])).toEqual([['SocialIssues', 'EthicalIssues'], ['EthicalIssues', PATH_END]]);

    const both = sessionsOf(
      run('old', [['M4', 'SocialIssues'], ['M4', 'EthicalIssues']]),
      run('s', [['M4', 'M4 - PreQuestions'], ['M4', 'SocialIssues'], ['M4', 'M4 - PostQuestions']]),
      run('e', [['M4', 'M4 - PreQuestions'], ['M4', 'EthicalIssues'], ['M4', 'M4 - PostQuestions']]),
    );
    expect(Object.fromEntries(both.map((s) => [s.runId, s.modules.M4?.version]))).toEqual({ old: 'old', s: 'new', e: 'new' });
    const p = pathLinks(both, defaultConfig, 'M4');
    expect(p.n).toBe(3);
    expect(p.nodes.map((n) => n.id)).toEqual(['M4 - PreQuestions', 'SocialIssues', 'EthicalIssues', 'M4 - PostQuestions', PATH_END]);
    expect(p.links.map((l) => `${l.source} → ${l.target} ${l.sessions}`)).toEqual([
      'M4 - PreQuestions → SocialIssues 1', 'M4 - PreQuestions → EthicalIssues 1',
      'SocialIssues → EthicalIssues 1', 'SocialIssues → M4 - PostQuestions 1',
      'EthicalIssues → M4 - PostQuestions 1', 'EthicalIssues → #end 1',
      'M4 - PostQuestions → #end 2',
    ]);
    expect(p.links.every((l) => l.kind === 'forward')).toBe(true);
  });

  it('skips `unlisted` visits and puts scenes missing from modules.json after the configured ones', () => {
    const p = pathLinks(sessionsOf(run('1', [
      ['M1', 'Masonry Pre-Test'], ['unlisted', 'M1 - ExoskeletonLearning'], ['M1', 'Mystery Scene'], ['M1', 'Drywall Post Test'],
    ])), defaultConfig, 'M1');
    expect(link(p, 'Masonry Pre-Test', 'Mystery Scene')?.kind).toBe('forward');
    expect(link(p, 'Mystery Scene', 'Drywall Post Test')?.kind).toBe('back');
    expect(node(p, 'Mystery Scene')!.order).toBeGreaterThan(node(p, 'Drywall Post Test')!.order);
  });
});

describe('pathLinks, module level (Overview)', () => {
  it('collapses each module into one step, M0 → M4, last module → "end"', () => {
    const p = pathLinks(sessionsOf(
      run('a', M1_FULL),
      run('b', [['M0', 'Introduction'], ['M1', 'Masonry Pre-Test'], ['M1', 'M1 - Start']]),
      run('c', [['M0', 'Introduction'], ['M2', 'M2 - PreQuestion1'], ['M1', 'Masonry Pre-Test']]),
    ), defaultConfig, 'modules');
    expect(p.n).toBe(3);
    expect(p.nodes.map((n) => [n.id, n.sessions])).toEqual([['M0', 3], ['M1', 3], ['M2', 2], [PATH_END, 3]]);
    expect(link(p, 'M0', 'M1')).toMatchObject({ sessions: 2, moves: 2 });
    expect(link(p, 'M1', 'M2')).toMatchObject({ sessions: 1, runIds: ['a'] });
    expect(link(p, 'M1', PATH_END)).toMatchObject({ sessions: 2, runIds: ['b', 'c'] });
    expect(link(p, 'M2', 'M1')).toMatchObject({ kind: 'back', runIds: ['c'] });
    expect(node(p, 'M1')!.repeats).toBe(0);
    expect(pathRows(p).find((r) => r.from === 'M0' && r.to === 'M1')?.kind).toBe('next module');
  });

  it('click-through keys find the runs of a link and reject anything else', () => {
    const sessions = sessionsOf(run('a', M1_FULL), run('b', [['M1', 'Masonry Pre-Test'], ['M1', 'M1 - Start']]));
    expect(findPath(sessions, defaultConfig, pathKey('M1', 'Masonry Pre-Test', 'M1 - Start'))).toEqual({ scope: 'M1', label: 'Masonry Pre-Test → M1 - Start', runIds: ['a', 'b'] });
    expect(findPath(sessions, defaultConfig, pathKey('M1', 'M1 - Start', PATH_END))?.label).toBe('M1 - Start → End of session');
    expect(findPath(sessions, defaultConfig, pathKey('modules', 'M0', 'M1'))?.runIds).toEqual(['a']);
    expect(findPath(sessions, defaultConfig, 'M9|a|b')).toBeUndefined();
    expect(findPath(sessions, defaultConfig, 'M1|Masonry|Nowhere')).toBeUndefined();
    expect(findPath(sessions, defaultConfig, 'M1|a')).toBeUndefined();
  });

  it('no sessions → no nodes, n 0', () => {
    expect(pathLinks([], defaultConfig, 'M2')).toEqual({ scope: 'M2', n: 0, nodes: [], links: [] });
  });
});
