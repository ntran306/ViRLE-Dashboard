// Runtime check of the survey writes (D4), with the Firebase SDK mocked: an upload is one root update() of the
// dataset + active pointer + history entry, a switch is one root update() of pointer + history, every path is under
// dashboard/surveys*, push() only generates ids, nothing is ever null, and nothing else is called.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INSTRUMENT } from './dashboardRecords.ts';
import { INSTRUMENT_KEY, type SurveyDatasetDraft } from '../model/survey.ts';

const sdk = vi.hoisted(() => {
  const TS = { '.sv': 'timestamp' };
  let n = 0;
  return {
    TS,
    reset: () => { n = 0; },
    ref: vi.fn((_db: unknown, path?: string) => ({ path: path ?? '' })),
    push: vi.fn((...args: unknown[]) => ({ key: `-Okey${++n}`.padEnd(20, '0'), args })),
    update: vi.fn(async (_ref: unknown, _values: Record<string, unknown>) => {}),
    serverTimestamp: vi.fn(() => TS),
    onValue: vi.fn((_ref: unknown, cb: (snap: { val(): unknown }) => void) => {
      cb({ val: () => ({
        good: { name: 'SUS', instrument: 'SUS', by: 'a@x.org', atMs: 1, columns: { c00: { label: 'SUS', type: 'number' } }, rows: { user12: { c00: 70, c09: 1 }, user13: { c00: 'x' } } },
        bad: { name: 'x' },
      }) });
      return () => {};
    }),
  };
});
vi.mock('firebase/database', () => sdk);

const { activePaths, datasetPaths, parseSurveys, pointerValue, saveSurvey, setActiveSurvey, subscribeSurveys, surveyValue, uploadPaths, uploadSurvey } = await import('./surveys.ts');
const db = {} as never;
const PATHS = /^dashboard\/(surveys|surveyActive|surveyActiveHistory)(\/|$)/;
const DRAFT: SurveyDatasetDraft = {
  name: 'SUS wave 1', instrument: 'SUS',
  columns: { c00: { label: 'SUS total', type: 'number' }, c01: { label: 'Group', type: 'category' } },
  rows: { user12: { c00: 72.5, c01: 'A' }, '0013': { c00: 40 } },
};
const K1 = '-Okey1'.padEnd(20, '0');
const K2 = '-Okey2'.padEnd(20, '0');

beforeEach(() => { vi.clearAllMocks(); sdk.reset(); });

function written(): Record<string, unknown> {
  expect(sdk.update).toHaveBeenCalledTimes(1);
  const [target, values] = sdk.update.mock.calls[0];
  expect(target).toEqual({ path: '' });
  for (const [path, v] of Object.entries(values)) {
    expect(path).toMatch(PATHS);
    expect(v).not.toBeNull();
  }
  for (const [, path] of sdk.ref.mock.calls) if (path !== undefined) expect(path).toMatch(PATHS);
  for (const call of sdk.push.mock.calls) expect(call).toHaveLength(1);
  return values;
}

describe('uploadSurvey', () => {
  it('writes the dataset, the active pointer and one history entry in a single root update', async () => {
    expect(await uploadSurvey(db, DRAFT, 'jane@example.com', ' first upload ')).toBe(K1);
    const pointer = { datasetId: K1, by: 'jane@example.com', atMs: sdk.TS, note: 'first upload' };
    expect(written()).toEqual({
      [`dashboard/surveys/${K1}`]: { ...DRAFT, by: 'jane@example.com', atMs: sdk.TS },
      'dashboard/surveyActive/SUS': pointer,
      [`dashboard/surveyActiveHistory/SUS/${K2}`]: pointer,
    });
  });

  it.each<[string, Partial<SurveyDatasetDraft>, RegExp]>([
    ['an empty name', { name: '' }, /name/],
    ['an instrument with a space', { instrument: 'NASA TLX' }, /instrument/],
    ['no columns', { columns: {} }, /no columns/],
    ['column key c60', { columns: { c60: { label: 'x', type: 'number' } }, rows: { user12: { c60: 1 } } }, /column key/],
    ['a column named after its header', { columns: { email: { label: 'Email', type: 'category' } }, rows: { user12: { email: 'a' } } }, /column key/],
    ['a text column type', { columns: { c00: { label: 'x', type: 'text' as 'number' } } }, /column type/],
    ['no rows', { rows: {} }, /no rows/],
    ['2,001 rows', { rows: Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`u${i}`, { c00: i }])) }, /2001 rows/],
    ['an ID with upper case', { rows: { User12: { c00: 1 } } }, /storable/],
    ['an empty row', { rows: { user12: {} } }, /no values/],
    ['text in a number column', { rows: { user12: { c00: '1' } } }, /doesn't fit/],
    ['a 41-character category', { rows: { user12: { c01: 'x'.repeat(41) } } }, /doesn't fit/],
    ['a cell for an undefined column', { rows: { user12: { c05: 1 } } }, /doesn't fit/],
    ['NaN', { rows: { user12: { c00: Number.NaN } } }, /doesn't fit/],
  ])('refuses %s before touching the SDK', async (_, change, msg) => {
    await expect(uploadSurvey(db, { ...DRAFT, ...change }, 'a@x.org')).rejects.toThrow(msg);
    expect(sdk.push).not.toHaveBeenCalled();
    expect(sdk.update).not.toHaveBeenCalled();
  });

  it('refuses without an email and passes a server rejection through', async () => {
    await expect(uploadSurvey(db, DRAFT, '')).rejects.toThrow(/Sign in/);
    sdk.update.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
    await expect(uploadSurvey(db, DRAFT, 'a@x.org')).rejects.toThrow(/PERMISSION_DENIED/);
  });

  it('accepts exactly 2,000 rows and 60 columns', () => {
    const columns = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`c${String(i).padStart(2, '0')}`, { label: `Q${i}`, type: 'number' as const }]));
    const rows = Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`u${i}`, { c59: i }]));
    expect(Object.keys(surveyValue({ ...DRAFT, columns, rows }, 'a@x.org').rows as object)).toHaveLength(2000);
  });
});

describe('saveSurvey', () => {
  it('writes only the dataset, in a single root update (the active pointer is left as it is)', async () => {
    expect(await saveSurvey(db, DRAFT, 'jane@example.com')).toBe(K1);
    expect(written()).toEqual({ [`dashboard/surveys/${K1}`]: { ...DRAFT, by: 'jane@example.com', atMs: sdk.TS } });
    expect(sdk.push).toHaveBeenCalledTimes(1);
  });
  it('refuses a bad draft or no email before touching the SDK', async () => {
    await expect(saveSurvey(db, { ...DRAFT, rows: {} }, 'a@x.org')).rejects.toThrow(/no rows/);
    await expect(saveSurvey(db, DRAFT, '')).rejects.toThrow(/Sign in/);
    expect(sdk.push).not.toHaveBeenCalled();
    expect(sdk.update).not.toHaveBeenCalled();
    expect(datasetPaths(K1)).toEqual([`dashboard/surveys/${K1}`]);
    expect(() => datasetPaths('../x')).toThrow();
  });
});

describe('setActiveSurvey', () => {
  it('writes the pointer and one history entry in a single root update', async () => {
    await setActiveSurvey(db, 'SUS', K2, 'jane@example.com');
    const pointer = { datasetId: K2, by: 'jane@example.com', atMs: sdk.TS };
    expect(written()).toEqual({ 'dashboard/surveyActive/SUS': pointer, [`dashboard/surveyActiveHistory/SUS/${K1}`]: pointer });
  });
  it.each<[string, string, string, string?]>([
    ['a bad instrument', 'SUS/x', K2], ['a bad dataset id', 'SUS', 'short'], ['a 201-character note', 'SUS', K2, 'n'.repeat(201)],
  ])('refuses %s', async (_, instrument, datasetId, note) => {
    await expect(setActiveSurvey(db, instrument, datasetId, 'a@x.org', note)).rejects.toThrow();
    expect(sdk.update).not.toHaveBeenCalled();
  });
});

describe('paths and reading', () => {
  it('uploadPaths / activePaths build only the survey paths', () => {
    expect(uploadPaths(K1, 'SUS', K2)).toEqual([`dashboard/surveys/${K1}`, 'dashboard/surveyActive/SUS', `dashboard/surveyActiveHistory/SUS/${K2}`]);
    expect(activePaths('NASA-TLX', K2)).toEqual(['dashboard/surveyActive/NASA-TLX', `dashboard/surveyActiveHistory/NASA-TLX/${K2}`]);
    expect(() => uploadPaths('../x', 'SUS', K2)).toThrow();
    expect(() => activePaths('SUS', 'a/b')).toThrow();
    expect(pointerValue(K1, 'a@x.org', '   ')).toEqual({ datasetId: K1, by: 'a@x.org', atMs: sdk.TS });
  });
  it('subscribeSurveys skips malformed datasets and cells of unknown columns or the wrong type', () => {
    const seen: Map<string, unknown>[] = [];
    subscribeSurveys(db, (m) => seen.push(m), () => {});
    expect(sdk.ref).toHaveBeenCalledWith(db, 'dashboard/surveys');
    expect([...seen[0].keys()]).toEqual(['good']);
    expect(parseSurveys(null).size).toBe(0);
    expect((seen[0].get('good') as { rows: unknown }).rows).toEqual({ user12: { c00: 70 }, user13: {} });
  });
  it('the instrument pattern is the same in the records file and the model', () => {
    expect(INSTRUMENT.source).toBe(INSTRUMENT_KEY.source);
  });
});
