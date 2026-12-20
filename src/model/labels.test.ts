import { describe, expect, it } from 'vitest';
import {
  activeLabelIds, applyLabelFilter, assignProblem, describeLabelFilter, findLabelByName, labelDefProblem, labelFilterParams,
  labelNameProblem, labelUsage, LABEL_COLORS, matchesLabelFilter, MAX_LABEL_DEFS, MAX_LABELS_PER_SESSION, normalizeLabelName,
  parseLabelAssignHistory, parseLabelDefs, parseLabelFilter, parseSessionLabels, pickerLabels, searchLabels, sessionLabelChips,
  type LabelAssign, type LabelData, type LabelDef,
} from './labels.ts';

const id = (tag: string) => `-O${tag}`.padEnd(20, '0');
const A = id('a'), B = id('b'), C = id('c'), OLD = id('old'), GONE = id('gone');
const def = (name: string, extra: Partial<LabelDef> = {}): LabelDef => ({ name, color: 'blue', archived: false, by: 'x@y.z', atMs: 1, ...extra });
const on = (extra: Partial<LabelAssign> = {}): LabelAssign => ({ on: true, by: 'x@y.z', atMs: 2, ...extra });
const defs = new Map<string, LabelDef>([[A, def('Pilot')], [B, def('retest', { color: 'red' })], [C, def('Excluded')], [OLD, def('Old tag', { archived: true })]]);
const data = (assigns: Record<string, Record<string, LabelAssign>>, d: ReadonlyMap<string, LabelDef> = defs): LabelData => ({
  defs: d, assigns: new Map(Object.entries(assigns).map(([r, m]) => [r, new Map(Object.entries(m))])),
});

describe('parsers', () => {
  it('defs: keeps valid records with push-id keys, drops the rest', () => {
    const m = parseLabelDefs({
      [A]: { name: 'Pilot', color: 'teal', archived: false, by: 'a@b.c', atMs: 5, description: 'first ten' },
      [B]: { name: 'x', color: 'pink', archived: false, by: 'a', atMs: 1 },
      [C]: { name: '  ', color: 'blue', archived: false, by: 'a', atMs: 1 },
      short: { name: 'x', color: 'blue', archived: false, by: 'a', atMs: 1 },
      [OLD]: { name: 'x', color: 'blue', by: 'a', atMs: 1 },
    });
    expect([...m.keys()]).toEqual([A]);
    expect(m.get(A)).toEqual({ name: 'Pilot', color: 'teal', archived: false, by: 'a@b.c', atMs: 5, description: 'first ten' });
    expect(parseLabelDefs(null).size).toBe(0);
  });
  it('assignments: runId → labelId → record; malformed entries and empty runs dropped', () => {
    const m = parseSessionLabels({ r1: { [A]: { on: true, by: 'a', atMs: 1, note: 'n' }, [B]: { on: 'yes', by: 'a', atMs: 1 } }, r2: { bad: { on: true, by: 'a', atMs: 1 } }, r3: 5 });
    expect([...m.keys()]).toEqual(['r1']);
    expect(m.get('r1')?.get(A)).toEqual({ on: true, by: 'a', atMs: 1, note: 'n' });
  });
  it('history entries need a push-id labelId', () => {
    expect(parseLabelAssignHistory({ labelId: A, on: false, by: 'a', atMs: 3 })).toEqual({ labelId: A, on: false, by: 'a', atMs: 3 });
    expect(parseLabelAssignHistory({ labelId: 'x', on: false, by: 'a', atMs: 3 })).toBeNull();
  });
});

describe('names and limits', () => {
  it('normalizes: trimmed, inner whitespace collapsed', () => {
    expect(normalizeLabelName('  Needs   review \t')).toBe('Needs review');
  });
  it('unique ignoring case, archived defs included; the def itself is not a duplicate of itself', () => {
    expect(labelNameProblem(' pilot ', defs)).toContain('“Pilot” already exists');
    expect(labelNameProblem('OLD TAG', defs)).toContain('archived');
    expect(labelNameProblem('Pilot', defs, A)).toBeNull();
    expect(labelNameProblem('Pilot', defs, B)).toContain('already exists');
    expect(findLabelByName(defs, 'RETEST')?.[0]).toBe(B);
  });
  it('1–40 characters after trimming', () => {
    expect(labelNameProblem('   ', defs)).toBe('Give the label a name.');
    expect(labelNameProblem('n'.repeat(40), defs)).toBeNull();
    expect(labelNameProblem('n'.repeat(41), defs)).toContain('40');
    expect(labelNameProblem(` ${'n'.repeat(40)} `, defs)).toBeNull();
  });
  it('at most 50 defs (archived count); editing is still allowed at the limit', () => {
    const full = new Map<string, LabelDef>(Array.from({ length: MAX_LABEL_DEFS }, (_, i) => [id(`l${i}x`), def(`L${i}`, { archived: i % 2 === 0 })]));
    expect(labelDefProblem({ name: 'New', color: 'blue', archived: false }, full)).toContain('50');
    expect(labelDefProblem({ name: 'L1 renamed', color: 'green', archived: false }, full, id('l1x'))).toBeNull();
    expect(labelDefProblem({ name: 'New', color: 'blue', archived: false }, new Map([...full].slice(1)))).toBeNull();
  });
  it('colour enum and description ≤ 200', () => {
    expect(LABEL_COLORS).toHaveLength(8);
    expect(labelDefProblem({ name: 'New', color: 'pink' as 'blue', archived: false }, defs)).toContain('colours');
    expect(labelDefProblem({ name: 'New', color: 'blue', archived: false, description: 'd'.repeat(201) }, defs)).toContain('200');
    expect(labelDefProblem({ name: 'New', color: 'blue', archived: false, description: 'd'.repeat(200) }, defs)).toBeNull();
    expect(labelDefProblem({ name: 'New', color: 'blue', archived: false }, defs, GONE)).toContain('no longer exists');
  });
  it('at most 15 labels on one session; switching off is always allowed; archived and unknown labels cannot be switched on', () => {
    const many = new Map<string, LabelDef>(Array.from({ length: 16 }, (_, i) => [id(`m${i}x`), def(`M${i}`)]));
    const fifteen = data({ r1: Object.fromEntries(Array.from({ length: MAX_LABELS_PER_SESSION }, (_, i) => [id(`m${i}x`), on()])) }, many);
    expect(assignProblem('r1', id('m15x'), true, fifteen)).toContain('15');
    expect(assignProblem('r1', id('m3x'), true, fifteen)).toBeNull(); // already on
    expect(assignProblem('r1', id('m3x'), false, fifteen)).toBeNull();
    expect(assignProblem('r2', id('m15x'), true, fifteen)).toBeNull();
    expect(assignProblem('r1', OLD, true, data({}))).toContain('archived');
    expect(assignProblem('r1', OLD, false, data({ r1: { [OLD]: on() } }))).toBeNull();
    expect(assignProblem('r1', GONE, true, data({}))).toContain('no longer exists');
  });
});

describe('chips (PLAN §14.5: def exists && on; archived still shown, greyed)', () => {
  const d = data({ r1: { [B]: on({ note: 'why' }), [A]: on(), [C]: on({ on: false }), [OLD]: on(), [GONE]: on() } });
  it('only defs that exist and are on, live ones first, by name', () => {
    expect(sessionLabelChips('r1', d).map((c) => [c.name, c.archived])).toEqual([['Pilot', false], ['retest', false], ['Old tag', true]]);
    expect(sessionLabelChips('r1', d)[1]).toMatchObject({ id: B, color: 'red', note: 'why' });
    expect(sessionLabelChips('nobody', d)).toEqual([]);
  });
  it('active ids and usage count the same thing', () => {
    expect(activeLabelIds('r1', d).sort()).toEqual([A, B, OLD].sort());
    const d2 = data({ r1: { [A]: on(), [B]: on() }, r2: { [A]: on(), [C]: on({ on: false }) } });
    expect(Object.fromEntries(labelUsage(d2))).toEqual({ [A]: 2, [B]: 1, [C]: 0, [OLD]: 0 });
    expect(labelUsage(d2, ['r2']).get(A)).toBe(1);
  });
});

describe('label filter (PLAN §14.5)', () => {
  const d = data({ r1: { [A]: on() }, r2: { [B]: on() }, r3: { [A]: on(), [C]: on() }, r4: { [C]: on({ on: false }) }, r5: { [GONE]: on() } });
  const sessions = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map((runId) => ({ runId }));
  const run = (anyOf: string[], noneOf: string[]) => applyLabelFilter(sessions, { anyOf, noneOf }, d).map((s) => s.runId);
  it('“any of” [a, b] = has a OR b on', () => {
    expect(run([A, B], [])).toEqual(['r1', 'r2', 'r3']);
  });
  it('“none of” [c] = does not have c on (switched off counts as not having it)', () => {
    expect(run([], [C])).toEqual(['r1', 'r2', 'r4', 'r5', 'r6']);
  });
  it('both together; a label whose def is gone counts as not on', () => {
    expect(run([A], [C])).toEqual(['r1']);
    expect(run([GONE], [])).toEqual([]);
  });
  it('no filter returns the same array', () => {
    expect(applyLabelFilter(sessions, { anyOf: [], noneOf: [] }, d)).toBe(sessions);
    expect(applyLabelFilter(sessions, undefined, d)).toBe(sessions);
    expect(matchesLabelFilter(new Set(), { anyOf: [], noneOf: [] })).toBe(true);
  });
  it('URL: labels=<id,id>&nolabels=<id> round-trips; bad ids and duplicates are dropped', () => {
    const f = { anyOf: [A, B], noneOf: [C] };
    const qs = new URLSearchParams(labelFilterParams(f)).toString();
    expect(qs).toBe(`labels=${A}%2C${B}&nolabels=${C}`);
    expect(parseLabelFilter(qs)).toEqual(f);
    expect(parseLabelFilter(`labels=${A},bad,${A}&nolabels=`)).toEqual({ anyOf: [A], noneOf: [] });
    expect(labelFilterParams({ anyOf: [], noneOf: [] })).toEqual([]);
  });
  it('caption text names the labels', () => {
    expect(describeLabelFilter({ anyOf: [A, B], noneOf: [C] }, defs)).toBe('labels: any of Pilot, retest · none of Excluded');
    expect(describeLabelFilter({ anyOf: [GONE], noneOf: [] }, defs)).toBe('labels: any of unknown label');
    expect(describeLabelFilter({ anyOf: [], noneOf: [] }, defs)).toBe('');
  });
});

describe('picker', () => {
  it('archived labels only when a session in view has them or they are kept (selected)', () => {
    const d = data({ r1: { [OLD]: on() } });
    expect(pickerLabels(d, []).map((o) => o.def.name)).toEqual(['Excluded', 'Pilot', 'retest']);
    expect(pickerLabels(d, ['r1']).map((o) => o.def.name)).toEqual(['Excluded', 'Pilot', 'retest', 'Old tag']);
    expect(pickerLabels(d, [], [OLD]).map((o) => o.id)).toContain(OLD);
  });
  it('search: substring ignoring case, prefix matches first', () => {
    const opts = pickerLabels(data({}), []);
    expect(searchLabels(opts, 'E').map((o) => o.def.name)).toEqual(['Excluded', 'retest']);
    expect(searchLabels(opts, 'zz')).toEqual([]);
    expect(searchLabels(opts, '')).toHaveLength(3);
  });
});
