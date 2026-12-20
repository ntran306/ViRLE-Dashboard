// Runtime check of the label writes (PLAN §14), with the Firebase SDK mocked: each write is ONE root update() of the
// record plus its history entry, every path is under the four label nodes, push() only generates ids, no value is ever
// null (nothing is deleted), and nothing else is called.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => {
  const TS = { '.sv': 'timestamp' };
  let n = 0;
  return {
    TS,
    reset: () => { n = 0; },
    ref: vi.fn((_db: unknown, path?: string) => ({ path: path ?? '' })),
    push: vi.fn((...args: unknown[]) => ({ key: `-Opush${String(++n).padStart(14, '0')}`, args })),
    update: vi.fn(async (_ref: unknown, _values: Record<string, unknown>) => {}),
    serverTimestamp: vi.fn(() => TS),
    onValue: vi.fn((ref: { path: string }, cb: (snap: { val(): unknown }) => void) => {
      const L = '-Olabel1000000000000';
      const data: Record<string, unknown> = {
        'dashboard/labelDefs': { [L]: { name: 'Pilot', color: 'blue', archived: false, by: 'a@x.org', atMs: 1 }, short: { name: 'x', color: 'blue', archived: false, by: 'a', atMs: 1 } },
        'dashboard/sessionLabels': { r1: { [L]: { on: true, by: 'a@x.org', atMs: 2 } } },
      };
      cb({ val: () => data[ref.path] ?? { '-b': { labelId: L, on: false, by: 'b', atMs: 3 }, '-a': { labelId: L, on: true, by: 'a', atMs: 2 }, '-c': { on: true } } });
      return () => {};
    }),
  };
});
vi.mock('firebase/database', () => sdk);

const { assignPaths, labelDefPaths, labelDefValue, saveLabelDef, setSessionLabel, subscribeLabelDefs, subscribeSessionLabelHistory, subscribeSessionLabels } = await import('./labels.ts');
const db = {} as never;
const RUN = '20261201T101500Z_ab12';
const LABEL = '-Olabel1000000000000';
const PATHS = /^dashboard\/(labelDefs|labelDefHistory|sessionLabels|sessionLabelHistory)(\/|$)/;
const EMAIL = 'jane@example.com';

beforeEach(() => { vi.clearAllMocks(); sdk.reset(); });

function onlyLabelPaths() {
  for (const [, path] of sdk.ref.mock.calls) if (path !== undefined) expect(path).toMatch(PATHS);
  for (const [, values] of sdk.update.mock.calls) {
    for (const [path, v] of Object.entries(values)) {
      expect(path).toMatch(PATHS);
      expect(v).not.toBeNull();
    }
  }
  for (const call of sdk.push.mock.calls) expect(call).toHaveLength(1); // key generation only, no value
}

describe('saveLabelDef', () => {
  it('create: a new push id, def + history entry (the same record) in one root update', async () => {
    const id = await saveLabelDef(db, undefined, { name: '  Needs   review ', color: 'amber', archived: false, description: ' check M3 ' }, EMAIL);
    expect(id).toBe('-Opush00000000000001');
    expect(sdk.update).toHaveBeenCalledTimes(1);
    const [target, values] = sdk.update.mock.calls[0];
    expect(target).toEqual({ path: '' });
    const rec = { name: 'Needs review', color: 'amber', archived: false, by: EMAIL, atMs: sdk.TS, description: 'check M3' };
    expect(values).toEqual({ [`dashboard/labelDefs/${id}`]: rec, [`dashboard/labelDefHistory/${id}/-Opush00000000000002`]: rec });
    onlyLabelPaths();
  });
  it('edit (rename / archive): same id, no description key when empty', async () => {
    expect(await saveLabelDef(db, LABEL, { name: 'Pilot', color: 'slate', archived: true, description: '  ' }, EMAIL)).toBe(LABEL);
    const [, values] = sdk.update.mock.calls[0];
    expect(values[`dashboard/labelDefs/${LABEL}`]).toEqual({ name: 'Pilot', color: 'slate', archived: true, by: EMAIL, atMs: sdk.TS });
    expect(Object.keys(values)).toEqual([`dashboard/labelDefs/${LABEL}`, `dashboard/labelDefHistory/${LABEL}/-Opush00000000000001`]);
    onlyLabelPaths();
  });
  it.each<[string, Parameters<typeof labelDefValue>[0], RegExp]>([
    ['empty name', { name: '  ', color: 'blue', archived: false }, /name/],
    ['41 characters', { name: 'n'.repeat(41), color: 'blue', archived: false }, /40/],
    ['a colour outside the enum', { name: 'x', color: 'pink' as 'blue', archived: false }, /colour/],
    ['a 201-character description', { name: 'x', color: 'blue', archived: false, description: 'd'.repeat(201) }, /200/],
  ])('refuses %s before touching the SDK', async (_, input, why) => {
    await expect(saveLabelDef(db, undefined, input, EMAIL)).rejects.toThrow(why);
    expect(sdk.update).not.toHaveBeenCalled();
    expect(sdk.push).not.toHaveBeenCalled();
  });
  it.each(['', 'short', '../virle/runs/x0000000', 'a/b00000000000000000'])('refuses label id %j', async (id) => {
    await expect(saveLabelDef(db, id, { name: 'x', color: 'blue', archived: false }, EMAIL)).rejects.toThrow();
    expect(sdk.update).not.toHaveBeenCalled();
  });
  it('refuses without an email', async () => {
    await expect(saveLabelDef(db, undefined, { name: 'x', color: 'blue', archived: false }, '')).rejects.toThrow(/Sign in/);
    expect(sdk.update).not.toHaveBeenCalled();
  });
});

describe('setSessionLabel', () => {
  it('on: the assignment + a history entry with the labelId, in one root update', async () => {
    await setSessionLabel(db, RUN, LABEL, true, EMAIL, ' first ten ');
    expect(sdk.update).toHaveBeenCalledTimes(1);
    const rec = { on: true, by: EMAIL, atMs: sdk.TS, note: 'first ten' };
    expect(sdk.update.mock.calls[0][1]).toEqual({
      [`dashboard/sessionLabels/${RUN}/${LABEL}`]: rec,
      [`dashboard/sessionLabelHistory/${RUN}/-Opush00000000000001`]: { labelId: LABEL, ...rec },
    });
    onlyLabelPaths();
  });
  it('off (remove from the session) is a write of on: false, never a delete', async () => {
    await setSessionLabel(db, RUN, LABEL, false, EMAIL);
    expect(sdk.update.mock.calls[0][1][`dashboard/sessionLabels/${RUN}/${LABEL}`]).toEqual({ on: false, by: EMAIL, atMs: sdk.TS });
    onlyLabelPaths();
  });
  it.each<[string, string, string]>([
    ['run id with a slash', '../virle/runs/x', LABEL], ['run id with a dot', 'a.b', LABEL], ['empty run id', '', LABEL],
    ['label id not a push id', RUN, 'short'], ['label id with a slash', RUN, 'a/b00000000000000000'],
  ])('refuses %s before touching the SDK', async (_, runId, labelId) => {
    await expect(setSessionLabel(db, runId, labelId, true, EMAIL)).rejects.toThrow();
    expect(sdk.push).not.toHaveBeenCalled();
    expect(sdk.update).not.toHaveBeenCalled();
  });
  it('refuses a 201-character note, a missing email and a generated key that is not a push id', async () => {
    await expect(setSessionLabel(db, RUN, LABEL, true, EMAIL, 'n'.repeat(201))).rejects.toThrow(/200/);
    await expect(setSessionLabel(db, RUN, LABEL, true, '')).rejects.toThrow(/Sign in/);
    sdk.push.mockReturnValueOnce({ key: 'short', args: [] });
    await expect(setSessionLabel(db, RUN, LABEL, true, EMAIL)).rejects.toThrow(/history id/);
    expect(sdk.update).not.toHaveBeenCalled();
  });
  it('passes a server rejection through', async () => {
    sdk.update.mockRejectedValueOnce(Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' }));
    await expect(setSessionLabel(db, RUN, LABEL, true, EMAIL)).rejects.toThrow(/PERMISSION_DENIED/);
  });
});

describe('paths', () => {
  it('only under the label nodes', () => {
    expect(labelDefPaths(LABEL, LABEL)).toEqual([`dashboard/labelDefs/${LABEL}`, `dashboard/labelDefHistory/${LABEL}/${LABEL}`]);
    expect(assignPaths(RUN, LABEL, LABEL)).toEqual([`dashboard/sessionLabels/${RUN}/${LABEL}`, `dashboard/sessionLabelHistory/${RUN}/${LABEL}`]);
  });
});

describe('subscriptions (read only)', () => {
  it('defs, assignments and one run\'s history are parsed; malformed entries skipped', () => {
    let defs = new Map(); let assigns = new Map(); let hist: unknown[] = [];
    subscribeLabelDefs(db, (d) => { defs = d; }, () => {});
    subscribeSessionLabels(db, (a) => { assigns = a; }, () => {});
    subscribeSessionLabelHistory(db, RUN, (h) => { hist = h; }, () => {});
    expect([...defs.keys()]).toEqual([LABEL]);
    expect(assigns.get('r1')?.get(LABEL)).toEqual({ on: true, by: 'a@x.org', atMs: 2 });
    expect(hist).toEqual([{ labelId: LABEL, on: true, by: 'a', atMs: 2 }, { labelId: LABEL, on: false, by: 'b', atMs: 3 }]);
    expect(sdk.update).not.toHaveBeenCalled();
    onlyLabelPaths();
  });
  it('a bad run id gets an empty history without a subscription', () => {
    let hist: unknown[] | undefined;
    subscribeSessionLabelHistory(db, 'a/b', (h) => { hist = h; }, () => {});
    expect(hist).toEqual([]);
    expect(sdk.onValue).not.toHaveBeenCalled();
  });
});
