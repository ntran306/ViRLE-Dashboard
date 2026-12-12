// D5 viewer summary (summary.ts): small-n suppression, no ID-like strings, only known keys, size limit.
import { describe, expect, it } from 'vitest';
import { getAnalysis } from '../state/analysis.ts';
import { DEFAULT_VIEW } from '../state/url.ts';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { defaultConfig } from './config.ts';
import type { FlowFlag, FlowInput } from './flow.ts';
import { normalize } from './normalize.ts';
import type { StudyDecision } from './studyFilter.ts';
import { buildSummary, cell, parseSummaryJson, SUMMARY_JSON_MAX, summaryJson, type Cell, type SummaryBody, type SummaryInput } from './summary.ts';
import type { ModuleId, ModuleState, ModuleVisit, SceneVisit, Session } from './types.ts';

const SMALL = defaultConfig.smallN; // 3
const DAY = Date.UTC(2026, 11, 1, 15);

// ---- Hand-built sessions ---------------------------------------------------------------------------------------

function mv(runId: string, module: ModuleId, state: ModuleState, paired = false): ModuleVisit {
  const score = (pct: number) => ({ correct: 1, graded: 1, pct, questionIds: ['q'] });
  return {
    runId, module, state, scenes: [], startedMs: DAY, activeSec: 600, wallSec: 600,
    completed: state === 'completed', completedSource: state === 'completed' ? 'computed' : null,
    requiredMissing: [], optionalDone: [],
    pre: paired ? score(40) : null, post: paired ? score(80) : null, deltaPct: paired ? 40 : null, gain: paired ? 2 / 3 : null,
    replays: 0, lastScene: 'x',
  };
}

function session(runId: string, participantId: string, modules: Partial<Record<ModuleId, [ModuleState, boolean?]>>): Session {
  return {
    runId, participantId, environment: 'device', status: 'completed', orphan: false, missingRows: 0,
    startedMs: DAY, durationSec: 1800, pauseCount: 0, pausedTotalSec: 0, build: '1.0',
    modules: Object.fromEntries(Object.entries(modules).map(([m, [state, paired]]) => [m, mv(runId, m as ModuleId, state, paired)])),
    sceneVisits: [{ seq: 1, scene: 's1', answers: [], tasks: [], metrics: [] } as unknown as SceneVisit],
  };
}

const STUDY: StudyDecision = { included: true, source: 'auto', reasons: [] };
const flagged = (reason: string): StudyDecision => ({ included: false, source: 'flag', reasons: ['flagged'], flag: { devTrial: true, reason } as StudyDecision['flag'] });

function input(sessions: Session[], decisions: Record<string, StudyDecision> = {}): SummaryInput {
  const study = (id: string) => decisions[id] ?? STUDY;
  const fi: FlowInput = { allSessions: sessions, filters: { env: 'all', dev: false }, study };
  return { ...fi, sessions: sessions.filter((s) => study(s.runId).included) };
}

/** 5 study participants did M0 (paired), 2 of them started M1 (paired), 1 finished M1. */
function smallStudy(): Session[] {
  return [
    ...[1, 2, 3, 4, 5].map((i) => session(`20261201T10000${i}Z_aa0${i}`, `User${20 + i}`, i <= 2
      ? { M0: ['completed', true], M1: [i === 1 ? 'completed' : 'left', true] }
      : { M0: ['completed', true] })),
  ];
}

// ---- Cells ---------------------------------------------------------------------------------------------------------

describe('cell()', () => {
  it.each<[number, Cell]>([
    [0, { value: null, n: 0, suppressed: false }],
    [1, { value: null, n: null, suppressed: true }],
    [2, { value: null, n: null, suppressed: true }],
    [3, { value: 51.2, n: 3, suppressed: false }],
    [40, { value: 51.2, n: 40, suppressed: false }],
  ])('n %i', (n, expected) => {
    expect(cell(n === 0 ? null : 51.234, n, SMALL)).toEqual(expected);
  });
});

describe('totals mean pre / post count people, not visits', () => {
  it('2 people with 6 paired visits between them: hidden', () => {
    const two = [
      session('r1', 'User11', { M0: ['completed', true], M1: ['completed', true], M2: ['completed', true] }),
      session('r2', 'User12', { M0: ['completed', true], M1: ['completed', true], M2: ['completed', true] }),
      session('r3', 'User13', { M0: ['completed'] }),
    ];
    const s = buildSummary(input(two), defaultConfig);
    expect(s.totals.sessions.suppressed).toBe(false);
    expect(s.totals.meanPrePct).toEqual({ value: null, n: null, suppressed: true });
    expect(s.totals.meanPostPct).toEqual({ value: null, n: null, suppressed: true });
  });
});

describe('suppression (n < smallN)', () => {
  const s = buildSummary(input(smallStudy()), defaultConfig);
  const mod = (m: string) => s.modules.find((x) => x.module === m)!;

  it('totals over 5 sessions / participants are shown', () => {
    expect(s.totals.sessions).toEqual({ value: 5, n: 5, suppressed: false });
    expect(s.totals.participants).toEqual({ value: 5, n: 5, suppressed: false });
    expect(s.totals.meanPrePct).toEqual({ value: 40, n: 7, suppressed: false }); // 5 M0 + 2 M1 paired visits
    expect(s.smallN).toBe(SMALL);
  });

  it('M0 (5 started) is shown, with pre / post / Δ / gain', () => {
    const m0 = mod('M0');
    expect(m0.started.value).toBe(5);
    expect(m0.completed).toEqual({ value: 5, n: 5, suppressed: false });
    expect(m0.completionPct.value).toBe(100);
    expect(m0.medianActiveMin).toEqual({ value: 10, n: 5, suppressed: false });
    expect(m0.prePct).toMatchObject({ value: 40, n: 5, suppressed: false });
    expect(m0.postPct).toMatchObject({ value: 80, n: 5 });
    expect(m0.deltaPts.value).toBe(40);
    expect(m0.meanGain).toEqual({ value: 0.667, n: 5, suppressed: false });
  });

  it('M1 (2 started, 1 completed) is suppressed in every cell, CI included', () => {
    const m1 = mod('M1');
    for (const c of [m1.started, m1.completed, m1.completionPct, m1.medianActiveMin, m1.prePct, m1.postPct, m1.deltaPts, m1.meanGain]) {
      expect(c.suppressed).toBe(true);
      expect(c.value).toBeNull();
      expect(c.n).toBeNull();
    }
    expect(m1.prePct.lo).toBeNull();
    expect(m1.prePct.hi).toBeNull();
  });

  it('M2 (nobody) is 0 / null, not suppressed', () => {
    expect(mod('M2').started).toEqual({ value: 0, n: 0, suppressed: false });
    expect(mod('M2').completionPct).toEqual({ value: null, n: 0, suppressed: false });
  });

  it('flow boxes under smallN are suppressed (participants and runs)', () => {
    expect(s.flow.started.participants.value).toBe(5);
    const m1 = s.flow.completed.find((b) => b.key === 'completed_M1')!;
    expect(m1.participants.suppressed).toBe(true);
    expect(m1.runs.suppressed).toBe(true);
    expect(s.flow.completed.find((b) => b.key === 'completed_M2')!.participants).toEqual({ value: 0, n: 0, suppressed: false });
  });

  it('secondary suppression: one small exclusion reason also hides the next smallest one', () => {
    const study = smallStudy();
    const pilot = session('20261201T110001Z_bb01', 'User40', { M0: ['completed'] });
    const withdrew = [1, 2, 3, 4].map((i) => session(`20261201T11010${i}Z_cc0${i}`, `User5${i}`, { M0: ['left'] }));
    const dev = [1, 2, 3, 4, 5, 6].map((i) => session(`20261201T11020${i}Z_dd0${i}`, `User6${i}`, { M0: ['left'] }));
    const decisions: Record<string, StudyDecision> = Object.fromEntries([
      [pilot.runId, flagged('pilot')],
      ...withdrew.map((x) => [x.runId, flagged('withdrew')]),
      ...dev.map((x) => [x.runId, flagged('dev_trial')]),
    ]);
    const flags = new Map<string, FlowFlag>(Object.entries(decisions).map(([id, d]) => [id, d.flag as FlowFlag]));
    const out = buildSummary(input([...study, pilot, ...withdrew, ...dev], decisions), defaultConfig, flags);
    const by = Object.fromEntries(out.flow.excluded.map((b) => [b.reason, b.participants]));
    expect(by.pilot.suppressed).toBe(true);     // 1 < 3
    expect(by.withdrew.suppressed).toBe(true);  // 4, but the next smallest: else pilot = total − others
    expect(by.dev_trial).toEqual({ value: 6, n: 6, suppressed: false });
    expect(by.duplicate).toEqual({ value: 0, n: 0, suppressed: false });
    expect(out.flow.excludedTotal.participants.value).toBe(11);
    expect(out.flow.included.participants.value).toBe(5);
  });

  it('a question answered by fewer than smallN people is suppressed', () => {
    const synthetic = buildSummary(input(smallStudy()), defaultConfig);
    expect(synthetic.questions).toEqual([]); // hand-built visits carry no answers
    const fixture = summaryOf('cases', CASES_NOW);
    const small = fixture.questions.filter((q) => q.correctPct.suppressed);
    for (const q of small) expect(q.correctPct).toEqual({ value: null, n: null, suppressed: true });
    for (const q of fixture.questions.filter((x) => !x.correctPct.suppressed)) expect(q.correctPct.n === 0 || (q.correctPct.n ?? 0) >= SMALL).toBe(true);
  });
});

// ---- Fixtures: no IDs, only known keys ---------------------------------------------------------------------------

function analysisOf(name: string, now: number) {
  const dataset = normalize(loadFixture(name), defaultConfig, now);
  // cases.json holds only dev trials: summarize it with Show dev trials on, so there is something to check.
  return getAnalysis(dataset, name === 'cases' ? { ...DEFAULT_VIEW, dev: true } : DEFAULT_VIEW, defaultConfig);
}
function summaryOf(name: string, now = Date.UTC(2026, 11, 11)): SummaryBody {
  return buildSummary(analysisOf(name, now), defaultConfig);
}

/** Every key anywhere in `v`. */
function keysOf(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysOf(x, out); }
  return out;
}
/** Every string value anywhere in `v`. */
function stringsOf(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => stringsOf(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => stringsOf(x, out));
  return out;
}
/** Every cell (object with value / n / suppressed) anywhere in `v`. */
function cellsOf(v: unknown, out: Cell[] = []): Cell[] {
  if (Array.isArray(v)) v.forEach((x) => cellsOf(x, out));
  else if (v && typeof v === 'object') {
    if ('suppressed' in v) out.push(v as Cell);
    else Object.values(v).forEach((x) => cellsOf(x, out));
  }
  return out;
}

const ALLOWED_KEYS = new Set([
  'schema', 'population', 'smallN', 'firstDay', 'lastDay', 'totals', 'modules', 'flow', 'questions',
  'sessions', 'participants', 'completedSessions', 'completedPct', 'medianSessionMin', 'meanPrePct', 'meanPostPct',
  'module', 'name', 'started', 'completed', 'completionPct', 'medianActiveMin', 'prePct', 'postPct', 'deltaPts', 'meanGain',
  'value', 'n', 'suppressed', 'lo', 'hi',
  'enrolled', 'notStarted', 'excluded', 'excludedTotal', 'included', 'analyzed', 'key', 'label', 'runs', 'reason', 'ruleReasons',
  'questionId', 'phase', 'correctPct',
]);

describe.each([['synthetic-200', Date.UTC(2026, 11, 11)], ['cases', CASES_NOW]])('fixture %s', (name, now) => {
  const a = analysisOf(name, now);
  const body = buildSummary(a, defaultConfig);
  const json = summaryJson(body);

  it('has data (sanity)', () => {
    expect(a.sessions.length).toBeGreaterThan(0);
    expect(body.totals.sessions.value ?? 0).toBe(a.sessions.length >= SMALL ? a.sessions.length : 0);
  });

  it('contains no run ID and no participant ID of the dataset', () => {
    const lower = json.toLowerCase();
    const runIds = a.allSessions.map((s) => s.runId);
    const people = [...new Set(a.allSessions.map((s) => s.participantId.trim().toLowerCase()))]
      .filter((p) => p.length >= 3 && /\d/.test(p)); // IDs like "editor" or "pending" are plain words in labels
    expect(runIds.length).toBeGreaterThan(0);
    expect(people.length).toBeGreaterThan(0);
    for (const id of runIds) expect(lower).not.toContain(id.toLowerCase());
    // A participant ID only as a whole word (so "user1" isn't found inside a question's text by accident).
    for (const p of people) expect(lower).not.toMatch(new RegExp(`(^|[^a-z0-9])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`));
  });

  it('contains nothing shaped like an ID, an email or a time finer than a day', () => {
    for (const s of stringsOf(body)) {
      expect(s).not.toMatch(/\d{8}T\d{6}Z/);                   // run ID / UTC timestamp
      expect(s).not.toMatch(/@/);                              // email
      expect(s).not.toMatch(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/); // date-time
      expect(s).not.toMatch(/^-[A-Za-z0-9_-]{19}$/);           // push id
      expect(s).not.toMatch(/^user\s*\d+$/i);                  // a bare participant ID
    }
    expect(json).not.toMatch(/\d{10,}/);                       // no epoch seconds / ms anywhere
    for (const d of [body.firstDay, body.lastDay]) expect(String(d)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('has only known keys (no field can carry rows)', () => {
    expect([...keysOf(body)].filter((k) => !ALLOWED_KEYS.has(k))).toEqual([]);
  });

  it('every cell is either suppressed (null, null) or has n = 0 or n ≥ smallN', () => {
    const cells = cellsOf(body);
    expect(cells.length).toBeGreaterThan(50);
    for (const c of cells) {
      if (c.suppressed) expect([c.value, c.n]).toEqual([null, null]);
      else expect(c.n === 0 || (c.n ?? 0) >= SMALL).toBe(true);
    }
  });

  it(`fits the ${SUMMARY_JSON_MAX.toLocaleString('en-US')}-character limit and reads back`, () => {
    expect(json.length).toBeLessThan(SUMMARY_JSON_MAX);
    expect(parseSummaryJson(json)).toEqual(body);
  });

  it('matches the Overview: sessions, the funnel and the flow chart', () => {
    const all = a.all();
    if (a.sessions.length >= SMALL) expect(body.totals.sessions.value).toBe(a.sessions.length);
    for (const f of all.overview.funnel) {
      const m = body.modules.find((x) => x.module === f.module)!;
      if (!m.started.suppressed) expect(m.started.value).toBe(f.started);
      if (!m.completed.suppressed) expect(m.completed.value).toBe(f.completed);
    }
  });
});

describe('summaryJson / parseSummaryJson', () => {
  it('refuses a summary over the limit', () => {
    const body = buildSummary(input(smallStudy()), defaultConfig);
    const big = { ...body, questions: Array.from({ length: 2000 }, (_, i) => ({ questionId: `q${i}`, module: 'M0' as const, phase: 'pre' as const, label: 'x'.repeat(100), correctPct: cell(50, 10, SMALL) })) };
    expect(() => summaryJson(big)).toThrow(/limit is 200,000/);
  });
  it.each([undefined, 42, '', 'not json', '{}', JSON.stringify({ schema: 2, totals: {}, modules: [], flow: {}, questions: [] })])('rejects %s', (v) => {
    expect(parseSummaryJson(v)).toBeNull();
  });
});
