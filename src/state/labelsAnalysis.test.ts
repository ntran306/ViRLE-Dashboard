// Custom labels (PLAN §14) in getAnalysis and the URL: a filter only, applied last; never a status, the study split or
// the pool counts; ignored without label data; ?labels= / ?nolabels= round-trip.
import { describe, expect, it } from 'vitest';
import { defaultConfig as config } from '../model/config.ts';
import type { LabelAssign, LabelData, LabelDef } from '../model/labels.ts';
import { normalize } from '../model/normalize.ts';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { getAnalysis } from './analysis.ts';
import { FILTER_KEYS, filterSearch, linkTo, parseView, serializeView, type ViewFilters } from './url.ts';

const dataset = normalize(loadFixture('cases'), config, CASES_NOW);
const runs = dataset.sessions.map((s) => s.runId);
const A = '-Olabel1000000000000', B = '-Olabel2000000000000', C = '-Olabel3000000000000';
const def = (name: string, archived = false): LabelDef => ({ name, color: 'blue', archived, by: 'a@x.org', atMs: 1 });
const on: LabelAssign = { on: true, by: 'a@x.org', atMs: 2 };
const labels: LabelData = {
  defs: new Map([[A, def('Pilot')], [B, def('Retest')], [C, def('Old', true)]]),
  assigns: new Map([
    [runs[0], new Map([[A, on]])],
    [runs[1], new Map([[B, on], [C, on]])],
    [runs[2], new Map([[A, on], [C, on]])],
    [runs[3], new Map([[A, { ...on, on: false }]])],
  ]),
};
const filters = (over: Partial<ViewFilters> = {}): ViewFilters => ({ env: 'all', dev: true, ...over });
const ids = (f: Partial<ViewFilters>, l: LabelData | undefined = labels) => getAnalysis(dataset, filters(f), config, undefined, undefined, l).sessions.map((s) => s.runId);

describe('label filter in getAnalysis', () => {
  it('any of / none of / both, after the other filters', () => {
    expect(ids({ labels: [A, B] })).toEqual([runs[0], runs[1], runs[2]]);
    expect(ids({ nolabels: [C] })).toEqual(runs.filter((r) => r !== runs[1] && r !== runs[2]));
    expect(ids({ labels: [A], nolabels: [C] })).toEqual([runs[0]]);
    expect(ids({ labels: [A], q: 'no such participant' })).toEqual([]);
  });
  it('labels never change a status, the study / dev split or the pool counts', () => {
    const plain = getAnalysis(dataset, filters(), config);
    const lab = getAnalysis(dataset, filters({ labels: [A] }), config, undefined, undefined, labels);
    expect([lab.studyCount, lab.devCount, lab.poolCount]).toEqual([plain.studyCount, plain.devCount, plain.poolCount]);
    for (const s of lab.sessions) {
      expect(s.status).toBe(plain.byRunId(s.runId)?.status);
      expect(lab.study(s.runId)).toEqual(plain.study(s.runId));
    }
    expect(lab.labelFilter).toEqual({ anyOf: [A], noneOf: [] });
  });
  it('without label data (signed out, read denied) the filter is ignored, not an empty view', () => {
    const a = getAnalysis(dataset, filters({ labels: [A] }), config);
    expect(a.sessions).toHaveLength(dataset.sessions.length);
    expect(a.labelFilter).toEqual({ anyOf: [], noneOf: [] });
  });
  it('a new label snapshot re-filters; views without a label filter are reused', () => {
    const noFilter = getAnalysis(dataset, filters(), config, undefined, undefined, labels);
    const moved: LabelData = { defs: labels.defs, assigns: new Map([[runs[5], new Map([[A, on]])]]) };
    expect(getAnalysis(dataset, filters(), config, undefined, undefined, moved)).toBe(noFilter);
    expect(ids({ labels: [A] }, moved)).toEqual([runs[5]]);
    expect(ids({ labels: [A] })).toEqual([runs[0], runs[2]]);
  });
});

describe('label filter in the URL', () => {
  it('round-trips and is a global filter key (kept by links, cleared with the rest)', () => {
    const f = parseView(`labels=${A},${B}&nolabels=${C}&dev=1`);
    expect(f).toMatchObject({ labels: [A, B], nolabels: [C], dev: true });
    expect(parseView(serializeView(f))).toEqual(f);
    expect(FILTER_KEYS).toContain('labels');
    expect(FILTER_KEYS).toContain('nolabels');
    expect(filterSearch(`labels=${A}&tab=x`).toString()).toBe(`labels=${encodeURIComponent(A)}`);
    expect(linkTo(`?labels=${A}`, '/sessions')).toEqual({ pathname: '/sessions', search: `?labels=${encodeURIComponent(A)}` });
  });
  it('bad ids are dropped; an empty filter leaves no params', () => {
    expect(parseView('labels=bad,../x&nolabels=')).not.toHaveProperty('labels');
    expect(serializeView({ env: 'all', dev: false, labels: [], nolabels: undefined })).toBe('');
  });
});
