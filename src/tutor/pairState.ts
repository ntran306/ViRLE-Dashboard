// The Pair headsets page as pure functions (PLAN §16.5): which state it is in, how often to ask the laptop, and every
// line of text that depends on the state. No React, no network.
//
// | state      | when, checked in this order                                                                       |
// |------------|---------------------------------------------------------------------------------------------------|
// | no_key     | no key in this tab, or the laptop answered 403 (which also forgets the key). No request is made.    |
// | connecting | key present, first answer not in yet (at most 1 s, or until the browser's permission is answered)  |
// | not_laptop | key present, network error or no answer within 1 s                                                 |
// | pairing    | 200, pairing_open                                                                                 |
// | starting   | 200, tutor_running, speech_ready or gemini_ok false                                                |
// | closed     | 200, all true, closed_reason set                                                                  |
// | ready      | 200, all true, no window opened since the tutor started                                           |
//
// pairing comes before starting: the launcher opens the first window at once, about 30 s before speech is ready, and
// that code already works on the headsets.
import type { ClosedReason, LabStatus, PairedHeadset } from '../data/labApi.ts';

export type PairPhase = 'no_key' | 'connecting' | 'not_laptop' | 'starting' | 'ready' | 'pairing' | 'closed';
export type Link = 'pending' | 'lost' | 'ok';
/** The browser's local-network permission for this site, where it can be asked. */
export type Permission = 'granted' | 'prompt' | 'denied' | 'unknown';

export function phaseOf(hasKey: boolean, link: Link, s: LabStatus | null): PairPhase {
  if (!hasKey) return 'no_key';
  if (link === 'pending') return 'connecting';
  if (link === 'lost' || !s) return 'not_laptop';
  if (s.pairingOpen) return 'pairing';
  if (!laptopReady(s)) return 'starting';
  return s.closedReason ? 'closed' : 'ready';
}

export const laptopReady = (s: LabStatus): boolean => s.tutorRunning && s.speechReady && s.geminiOk;

export const POLL = { pairingMs: 2000, visibleMs: 3000, hiddenMs: 30_000, retryMs: 1000 } as const;
export const pollDelay = (phase: PairPhase, visible: boolean): number => (!visible ? POLL.hiddenMs : phase === 'pairing' ? POLL.pairingMs : POLL.visibleMs);

export type Tone = 'good' | 'wait' | 'off';
export function pillOf(phase: PairPhase, s: LabStatus | null): { text: string; tone: Tone } {
  switch (phase) {
    case 'no_key': case 'not_laptop': return { text: 'Not connected', tone: 'off' };
    case 'connecting': return { text: 'Connecting…', tone: 'wait' };
    case 'starting': return { text: 'Starting…', tone: 'wait' };
    default: return s && laptopReady(s) ? { text: 'Ready', tone: 'good' } : { text: 'Starting…', tone: 'wait' };
  }
}

export const LAUNCHER = 'START_TUTOR_WIFI.cmd';
/** Speech usually loads in about 30 s; after this long the page says where to look. */
export const SLOW_START_MS = 90_000;

export interface CheckRow { key: 'tutor' | 'speech' | 'gemini' | 'link'; label: string; state: 'ok' | 'wait' | 'bad' | 'unknown'; hint?: string }
export function checklist(phase: PairPhase, s: LabStatus | null, permission: Permission, startingForMs: number): CheckRow[] {
  const on = s !== null;
  const lost = phase === 'not_laptop';
  const denied = lost && permission === 'denied';
  return [
    {
      key: 'tutor', label: 'Tutor running',
      state: on ? (s.tutorRunning ? 'ok' : 'bad') : lost ? (denied ? 'unknown' : 'bad') : 'wait',
      hint: on ? (s.tutorRunning ? undefined : `Close the tutor window and start ${LAUNCHER} again.`)
        : lost && !denied ? `The tutor on this laptop isn't answering — is ${LAUNCHER} still open?` : undefined,
    },
    {
      key: 'speech', label: 'Speech ready', state: on ? (s.speechReady ? 'ok' : 'wait') : 'unknown',
      hint: on && !s.speechReady ? (startingForMs > SLOW_START_MS ? 'Taking longer than usual. Look for a message in the tutor window, or restart it.' : 'Loading, about 30 s') : undefined,
    },
    {
      key: 'gemini', label: 'Gemini key OK', state: on ? (s.geminiOk ? 'ok' : 'bad') : 'unknown',
      hint: on && !s.geminiOk ? 'Check the key in .env, then restart the launcher.' : undefined,
    },
    {
      key: 'link', label: 'Secure link from the launcher', state: on ? 'ok' : denied ? 'bad' : lost ? 'unknown' : 'wait',
      hint: denied ? 'The browser is blocking this page from the tutor. Select the icon left of the address, allow local network access, then reload.'
        : phase === 'connecting' && permission === 'prompt' ? 'Choose Allow when the browser asks about devices on your local network.' : undefined,
    },
  ];
}

export function closedText(reason: ClosedReason | null): string {
  switch (reason) {
    case 'timeout': return 'Code expired';
    case 'wrong_codes': return 'Closed after 5 wrong codes — start a new code';
    default: return 'Pairing closed';
  }
}

/** Why the laptop refused to open a window (its error codes), as one line with the fix. */
export function refusalText(code: string): string {
  switch (code) {
    case 'network_not_24': return "This laptop's network can't be used for pairing. Connect it to the lab Wi-Fi, then restart the launcher.";
    case 'session_expired': return `The tutor session has ended. Close the tutor window and start ${LAUNCHER} again.`;
    case 'pairing_off': return `Wi-Fi pairing is off. Close the tutor window and start ${LAUNCHER}.`;
    default: return "The laptop couldn't do that. Try again.";
  }
}

const DAY = 86_400_000;
const midnight = (ms: number): number => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
/** Header line about the date all pairings end; `soon` from 2 days before. */
export function expiryLine(endMs: number | undefined, nowMs: number, fmtDate: (ms: number) => string): { text: string; tone: 'plain' | 'soon' } | null {
  if (endMs === undefined) return null;
  const date = fmtDate(endMs);
  if (endMs <= nowMs) return { text: `Pairing ended ${date} — restart ${LAUNCHER}, then pair all headsets again`, tone: 'soon' };
  const days = Math.round((midnight(endMs) - midnight(nowMs)) / DAY);
  if (days > 2) return { text: `Pairing valid until ${date}`, tone: 'plain' };
  const when = days === 0 ? 'Ends today' : days === 1 ? 'Ends tomorrow' : `Ends in ${days} days`;
  return { text: `${when} — pair all headsets again after ${date}`, tone: 'soon' };
}

export function countdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** Seconds left now, from the last answer's expires_in_s. */
export const secondsLeft = (s: LabStatus, receivedAtMs: number, nowMs: number): number => Math.max(0, s.expiresInS - Math.max(0, nowMs - receivedAtMs) / 1000);

/** One row per headset, in the order they paired; a headset that paired twice keeps its place and its latest time. */
export function pairedRows(paired: readonly PairedHeadset[]): PairedHeadset[] {
  const byDevice = new Map<string, PairedHeadset>();
  for (const p of paired) byDevice.set(p.device6, { ...p, n: byDevice.get(p.device6)?.n ?? byDevice.size + 1 });
  return [...byDevice.values()];
}
export const pairedCount = (n: number): string => (n === 0 ? 'No headsets paired yet' : `${n} headset${n === 1 ? '' : 's'} paired`);

/** Digits one by one, so a screen reader doesn't read the code as two numbers. */
export const spokenCode = (code: string): string => code.split('-').map((g) => [...g].join(' ')).join(', ');

/** What the headset's status line says (ViRLETutorPairing.cs) and what to do about it. */
export const HEADSET_HELP: { says: string; means: string }[] = [
  { says: 'Not paired', means: 'Type the code shown here, then select Pair tutor.' },
  { says: 'Pairing…', means: 'Wait a few seconds.' },
  { says: 'Paired · laptop .23 · until 2027-01-04', means: 'Done. The headset stays paired until that date.' },
  { says: 'Wrong code — 4 tries left', means: 'Check the 9 digits and type them again. After 5 wrong codes the code stops working: get a new one.' },
  { says: 'Pairing closed — press P on the laptop for a new code', means: 'The code has expired. Select New code on this page.' },
  { says: 'Laptop not found — same Wi-Fi? tutor running?', means: `Put the headset on the lab Wi-Fi and check that ${LAUNCHER} is still open.` },
  { says: 'Pairing rejected — check you are on the lab Wi-Fi', means: 'The headset reached a different computer. Connect it to the lab Wi-Fi and pair again.' },
  { says: 'Pairing expired — enter a new code', means: 'The pairing date has passed. Pair the headset again.' },
  { says: 'No Wi-Fi', means: "Turn on Wi-Fi in the headset's settings and join the lab network." },
];
