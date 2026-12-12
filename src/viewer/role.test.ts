import { describe, expect, it } from 'vitest';
import { roleFor, type DataPhase, type Role, type ViewerEntry } from './role.ts';

describe('roleFor (the table in role.ts)', () => {
  it.each<[Parameters<typeof roleFor>[0], boolean, DataPhase, ViewerEntry, Role]>([
    ['disabled', true, 'ready', false, 'viewer'],
    ['disabled', false, 'ready', true, 'reader'],
    ['checking', false, 'denied', true, 'checking'],
    ['signed-out', false, 'denied', true, 'signed-out'],
    ['signed-in', false, 'ready', true, 'reader'],          // on both lists: the reader app
    ['signed-in', false, 'ready', 'pending', 'reader'],
    ['signed-in', false, 'error', true, 'reader'],
    ['signed-in', false, 'denied', true, 'viewer'],
    ['signed-in', false, 'denied', false, 'not-on-list'],
    ['signed-in', false, 'denied', 'pending', 'checking'],
    ['signed-in', false, 'loading', false, 'reader'],
    ['signed-in', false, 'loading', true, 'checking'],
    ['signed-in', false, 'loading', 'pending', 'checking'],
    ['signed-in', true, 'denied', false, 'not-on-list'],   // forcing only applies without sign-in (fixtures)
  ])('%s, forced %s, data %s, viewer entry %s → %s', (auth, forced, data, viewer, role) => {
    expect(roleFor(auth, forced, data, viewer)).toBe(role);
  });
});
