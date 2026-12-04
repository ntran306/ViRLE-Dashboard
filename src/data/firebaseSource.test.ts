import { beforeEach, describe, expect, it, vi } from 'vitest';

// Fake RTDB: records each onValue listener by path so tests can push snapshots and cancel errors.
const rtdb = vi.hoisted(() => {
  type Listener = { path: string; onNext: (snap: { val(): unknown }) => void; onCancel?: (err: Error) => void; off: () => void };
  const listeners: Listener[] = [];
  return {
    listeners,
    ref: (_db: unknown, path: string) => ({ path }),
    onValue: (r: { path: string }, onNext: Listener['onNext'], onCancel?: Listener['onCancel']) => {
      const l: Listener = { path: r.path, onNext, onCancel, off: () => {} };
      l.off = () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
      listeners.push(l);
      return l.off;
    },
    emit(path: string, value: unknown) {
      for (const l of listeners.filter((x) => x.path === path)) l.onNext({ val: () => value });
    },
    cancel(path: string, err: Error) {
      for (const l of listeners.filter((x) => x.path === path)) l.onCancel?.(err);
    },
  };
});

vi.mock('firebase/database', () => ({ ref: rtdb.ref, onValue: rtdb.onValue }));

const { firebaseSource, DATA_PATH, CONNECTED_PATH } = await import('./firebaseSource.ts');
const db = {} as Parameters<typeof firebaseSource>[0];

function rtdbError(code: string, path = '/virle'): Error {
  // Same shape as @firebase/database errorForServerCode().
  return Object.assign(new Error(`${code} at ${path}: Client doesn't have permission to access the desired data.`), { code: code.toUpperCase() });
}

describe('firebaseSource', () => {
  beforeEach(() => { rtdb.listeners.length = 0; });

  it('is a live source labelled firebase', () => {
    const s = firebaseSource(db);
    expect(s.label).toBe('firebase');
    expect(s.live).toBe(true);
  });

  it('listens on virle/ and .info/connected', () => {
    firebaseSource(db).subscribe(() => {}, () => {}, () => {});
    expect(rtdb.listeners.map((l) => l.path).sort()).toEqual([CONNECTED_PATH, DATA_PATH].sort());
    expect(DATA_PATH).toBe('virle');
  });

  it('skips .info/connected when no status callback is given', () => {
    firebaseSource(db).subscribe(() => {}, () => {});
    expect(rtdb.listeners.map((l) => l.path)).toEqual(['virle']);
  });

  it('passes every snapshot value of virle/ to onData', () => {
    const onData = vi.fn();
    firebaseSource(db).subscribe(onData, () => {});
    rtdb.emit('virle', { module0_intro: { a: 1 } });
    rtdb.emit('virle', { module0_intro: { a: 1, b: 2 } });
    rtdb.emit('virle', null);
    expect(onData.mock.calls.map((c) => c[0])).toEqual([{ module0_intro: { a: 1 } }, { module0_intro: { a: 1, b: 2 } }, null]);
  });

  it('maps .info/connected to { connected }', () => {
    const onStatus = vi.fn();
    firebaseSource(db).subscribe(() => {}, () => {}, onStatus);
    rtdb.emit('.info/connected', false);
    rtdb.emit('.info/connected', true);
    rtdb.emit('.info/connected', null);
    expect(onStatus.mock.calls.map((c) => c[0])).toEqual([{ connected: false }, { connected: true }, { connected: false }]);
  });

  it('forwards a PERMISSION_DENIED cancel to onError unchanged', () => {
    const onError = vi.fn();
    firebaseSource(db).subscribe(() => {}, onError, () => {});
    const err = rtdbError('permission_denied');
    rtdb.cancel('virle', err);
    expect(onError).toHaveBeenCalledWith(err);
  });

  it('unsubscribe removes both listeners', () => {
    const onData = vi.fn();
    const off = firebaseSource(db).subscribe(onData, () => {}, () => {});
    off();
    expect(rtdb.listeners).toEqual([]);
    rtdb.emit('virle', { x: 1 });
    expect(onData).not.toHaveBeenCalled();
  });
});
