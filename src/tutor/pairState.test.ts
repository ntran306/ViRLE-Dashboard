import { describe, expect, it } from 'vitest';
import type { LabStatus } from '../data/labApi.ts';
import {
  checklist, closedText, countdown, expiryLine, HEADSET_HELP, pairedCount, pairedRows, phaseOf, pillOf, pollDelay, refusalText, secondsLeft, spokenCode,
} from './pairState.ts';

const ready: LabStatus = {
  tutorRunning: true, speechReady: true, geminiOk: true, pairingAvailable: true, pairingOpen: false, code: null, expiresInS: 0, closedReason: null, paired: [],
};
const open: LabStatus = { ...ready, pairingOpen: true, code: '023-481772', expiresInS: 600 };

describe('phaseOf (§16.5)', () => {
  it.each([
    ['no_key', false, 'pending', null], ['no_key', false, 'ok', ready],
    ['connecting', true, 'pending', null],
    ['not_laptop', true, 'lost', null],
    ['starting', true, 'ok', { ...ready, speechReady: false }],
    ['starting', true, 'ok', { ...ready, geminiOk: false }],
    ['starting', true, 'ok', { ...ready, geminiOk: false, closedReason: 'manual' }],
    ['ready', true, 'ok', ready],
    ['pairing', true, 'ok', open],
    // The launcher opens the first window before speech is ready; that code works.
    ['pairing', true, 'ok', { ...open, speechReady: false }],
    ['closed', true, 'ok', { ...ready, closedReason: 'timeout' }],
  ] as const)('%s', (phase, hasKey, link, status) => {
    expect(phaseOf(hasKey, link, status as LabStatus | null)).toBe(phase);
  });

  it('polls every 2 s while pairing, 3 s while visible, 30 s when hidden', () => {
    expect(pollDelay('pairing', true)).toBe(2000);
    for (const p of ['not_laptop', 'starting', 'ready', 'closed'] as const) expect(pollDelay(p, true)).toBe(3000);
    for (const p of ['pairing', 'ready'] as const) expect(pollDelay(p, false)).toBe(30_000);
  });
});

describe('texts', () => {
  it('status pill', () => {
    expect(pillOf('no_key', null)).toEqual({ text: 'Not connected', tone: 'off' });
    expect(pillOf('not_laptop', null).tone).toBe('off');
    expect(pillOf('starting', { ...ready, speechReady: false })).toEqual({ text: 'Starting…', tone: 'wait' });
    expect(pillOf('ready', ready)).toEqual({ text: 'Ready', tone: 'good' });
    expect(pillOf('pairing', { ...open, speechReady: false }).tone).toBe('wait');
  });

  it('checklist: each red item has its fix', () => {
    const states = (rows: ReturnType<typeof checklist>) => Object.fromEntries(rows.map((r) => [r.key, r.state]));
    expect(states(checklist('ready', ready, 'unknown', 0))).toEqual({ tutor: 'ok', speech: 'ok', gemini: 'ok', link: 'ok' });
    const gem = checklist('starting', { ...ready, geminiOk: false }, 'unknown', 0).find((r) => r.key === 'gemini');
    expect(gem).toMatchObject({ state: 'bad', hint: 'Check the key in .env, then restart the launcher.' });
    const speech = (ms: number) => checklist('starting', { ...ready, speechReady: false }, 'unknown', ms).find((r) => r.key === 'speech');
    expect(speech(0)).toMatchObject({ state: 'wait', hint: 'Loading, about 30 s' });
    expect(speech(100_000)?.hint).toContain('Taking longer than usual');
    const lost = checklist('not_laptop', null, 'unknown', 0);
    expect(states(lost)).toEqual({ tutor: 'bad', speech: 'unknown', gemini: 'unknown', link: 'unknown' });
    expect(lost[0].hint).toBe("The tutor on this laptop isn't answering — is START_TUTOR_WIFI.cmd still open?");
  });

  it('checklist: names the browser permission when that is the cause', () => {
    const denied = checklist('not_laptop', null, 'denied', 0);
    expect(denied.find((r) => r.key === 'link')?.hint).toContain('allow local network access');
    expect(denied.find((r) => r.key === 'tutor')?.hint).toBeUndefined();
    expect(checklist('connecting', null, 'prompt', 0).find((r) => r.key === 'link')?.hint).toContain('Choose Allow');
  });

  it('close reasons and refusals', () => {
    expect(closedText('timeout')).toBe('Code expired');
    expect(closedText('manual')).toBe('Pairing closed');
    expect(closedText('wrong_codes')).toBe('Closed after 5 wrong codes — start a new code');
    expect(refusalText('network_not_24')).toContain('lab Wi-Fi');
    expect(refusalText('session_expired')).toContain('START_TUTOR_WIFI.cmd');
    expect(refusalText('http_500')).toContain('Try again');
  });

  it('pairing end date: amber from 2 days before', () => {
    const now = Date.UTC(2026, 11, 21, 15);
    const at = (d: number, h = 9) => Date.UTC(2026, 11, d, h);
    const line = (ms: number | undefined) => expiryLine(ms, now, (t) => new Date(t).toISOString().slice(0, 10));
    expect(line(undefined)).toBeNull();
    expect(line(at(24))).toEqual({ text: 'Pairing valid until 2026-12-24', tone: 'plain' });
    expect(line(at(23))).toEqual({ text: 'Ends in 2 days — pair all headsets again after 2026-12-23', tone: 'soon' });
    expect(line(at(22))?.text).toMatch(/^Ends tomorrow/);
    expect(line(at(21, 20))?.text).toMatch(/^Ends today/);
    expect(line(at(21))?.text).toMatch(/^Pairing ended 2026-12-21/);
  });

  it('countdown runs from the last answer', () => {
    expect(countdown(600)).toBe('10:00');
    expect(countdown(61.2)).toBe('1:02');
    expect(countdown(-3)).toBe('0:00');
    expect(secondsLeft(open, 1000, 11_000)).toBe(590);
    expect(secondsLeft(open, 1000, 10_000_000)).toBe(0);
  });

  it('one row per headset, in pairing order', () => {
    const rows = pairedRows([{ n: 1, device6: 'aaaaaa', atMs: 1 }, { n: 2, device6: 'bbbbbb', atMs: 2 }, { n: 3, device6: 'aaaaaa', atMs: 3 }, { n: 4, device6: 'cccccc', atMs: 4 }]);
    expect(rows.map((r) => [r.n, r.device6, r.atMs])).toEqual([[1, 'aaaaaa', 3], [2, 'bbbbbb', 2], [3, 'cccccc', 4]]);
    expect([0, 1, 2].map(pairedCount)).toEqual(['No headsets paired yet', '1 headset paired', '2 headsets paired']);
  });

  it('spells the code for screen readers', () => expect(spokenCode('023-481772')).toBe('0 2 3, 4 8 1 7 7 2'));
  it('explains all nine headset status lines', () => expect(HEADSET_HELP).toHaveLength(9));
});
