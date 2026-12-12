import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../model/config.ts';
import { buildSummary, type SummaryInput } from '../model/summary.ts';
import { summaryFlow } from './summaryFlow.ts';

describe('summaryFlow', () => {
  it('maps suppressed counts to NaN, keeps the rest, and has no run IDs', () => {
    const input: SummaryInput = { sessions: [], allSessions: [], filters: { env: 'all', dev: false }, study: () => ({ included: true, source: 'auto', reasons: [] }) };
    const s = buildSummary(input, defaultConfig);
    s.flow.started.participants = { value: null, n: null, suppressed: true };
    s.flow.started.runs = { value: null, n: null, suppressed: true };
    s.flow.included.participants = { value: 7, n: 7, suppressed: false };
    s.flow.included.runs = { value: 9, n: 7, suppressed: false };
    const f = summaryFlow(s);
    expect(Number.isNaN(f.started.participants)).toBe(true);
    expect(f.included).toMatchObject({ participants: 7, runs: 9, runIds: [] });
    expect(f.excluded).toHaveLength(4);
    expect(f.surveysOnly).toBeNull();
    for (const b of [f.enrolled, f.notStarted, f.started, f.included, ...f.excluded, ...f.completed, ...f.analyzed]) expect(b.runIds).toEqual([]);
  });
});
