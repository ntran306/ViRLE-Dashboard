// `/tutor/pair` (PLAN §16.5): connects headsets to the AI tutor on the lab laptop, in three steps from top to bottom.
// Needs no study data. The pairing code lives in this page's memory only (pairController.ts): it is never stored,
// logged or exported, and disappears when the page is left.
import { Check, Circle, CircleX, LoaderCircle, Mic, RectangleGoggles } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import ui from '../components/ui.module.css';
import type { LabStatus } from '../data/labApi.ts';
import { fmtClock, fmtDate } from '../lib/format.ts';
import { useLinkTo } from '../state/url.ts';
import {
  checklist, closedText, countdown, expiryLine, HEADSET_HELP, laptopReady, LAUNCHER, pairedCount, pairedRows, pillOf, refusalText, secondsLeft, spokenCode,
  type CheckRow,
} from '../tutor/pairState.ts';
import { TutorTabs } from '../tutor/TutorTabs.tsx';
import { usePairing } from '../tutor/usePairing.ts';
import styles from './PairPage.module.css';

const WINDOW_S = 600;

/** The time now, refreshed every `everyMs`. */
function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

export function PairPage() {
  const pair = usePairing();
  const { phase, status } = pair;
  const now = useNow(phase === 'pairing' ? 1000 : 5000);
  const pill = pillOf(phase, status);
  const expiry = expiryLine(status?.sessionExpiresAtMs, now, fmtDate);
  const laptopDone = status !== null && laptopReady(status);
  const headsets = pairedRows(status?.paired ?? []);

  return (
    <main className={ui.page}>
      <div className={ui.pageHead}>
        <h1>Connect headsets to the AI tutor</h1>
        <TutorTabs active="pair" />
      </div>
      <div className={styles.column}>
        <header className={styles.head}>
          <span className={styles.pill} data-tone={pill.tone} role="status">{pill.text}</span>
          {expiry ? <p className={styles.expiry} data-tone={expiry.tone}>{expiry.text}</p> : null}
        </header>

        {phase === 'no_key' ? (
          <Step n={1} title="Start the tutor on the lab laptop" state="current"><HowToConnect refused={pair.refused} /></Step>
        ) : laptopDone ? (
          <Step n={1} title="Laptop ready" state="done" />
        ) : (
          <Step n={1} title={phase === 'not_laptop' ? 'Laptop not connected' : 'Getting the laptop ready'} state="current">
            <Checks rows={checklist(phase, status, pair.permission, pair.startingSinceMs === null ? 0 : now - pair.startingSinceMs)} />
          </Step>
        )}

        <GetCode pair={pair} now={now} />

        <Step n={3} title="On each headset" state={phase === 'pairing' ? 'current' : 'next'}>
          <HeadsetSteps code={phase === 'pairing' ? status?.code ?? null : null} />
          {phase === 'pairing' || headsets.length > 0 ? (
            <section className={styles.paired} aria-label="Paired headsets">
              <div className={styles.pairedHead}>
                <h3>{phase === 'pairing' ? 'Paired now' : 'Paired with the last code'}</h3>
                {headsets.length ? <span>{pairedCount(headsets.length)}</span> : null}
              </div>
              {headsets.length ? (
                <ul>
                  {headsets.map((h) => (
                    <li key={h.device6}>
                      <span className={styles.ok}><Icon icon={Check} /></span>
                      <strong>Headset {h.n}</strong>
                      <span>{fmtClock(h.atMs)}</span>
                      <span className={ui.mono} title="First 6 characters of the headset's device id">{h.device6}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className={styles.waiting}>Waiting for the first headset…</p>}
            </section>
          ) : null}
        </Step>

        <Help />
        <p className={ui.srOnly} aria-live="polite">
          {phase === 'pairing' ? `Pairing is open. ${pairedCount(headsets.length)}.` : phase === 'closed' ? `${closedText(status?.closedReason ?? null)}.` : ''}
        </p>
      </div>
    </main>
  );
}

function Step({ n, title, state, children }: { n: number; title: string; state: 'done' | 'current' | 'next'; children?: ReactNode }) {
  return (
    <section className={styles.step} data-state={state} aria-labelledby={`pair-step-${n}`}>
      <div className={styles.stepHead}>
        <span className={styles.number} aria-hidden="true">{state === 'done' ? <Icon icon={Check} /> : n}</span>
        <h2 id={`pair-step-${n}`}>{title}</h2>
      </div>
      {children ? <div className={styles.stepBody}>{children}</div> : null}
    </section>
  );
}

function HowToConnect({ refused }: { refused: boolean }) {
  const to = useLinkTo();
  return (
    <>
      <p>
        {refused ? 'The tutor was restarted, so this page is no longer linked to it. ' : null}
        Re-open the dashboard from the tutor launcher ({LAUNCHER}) on the lab laptop.
      </p>
      <ol className={styles.howTo}>
        <li>On the lab laptop, open the tutor folder and double-click <code>{LAUNCHER}</code>. Keep its window open.</li>
        <li>This page opens by itself in Chrome or Edge. Sign in if asked, and choose <strong>Allow</strong> if the browser asks about devices on your local network.</li>
        <li>Wait about 30 seconds until the top of the page says <strong>Ready</strong>, then get a code.</li>
      </ol>
      <p className={styles.quiet}>On another computer you can still <Link className={ui.textLink} to={to('/tutor')}>see tutor insights</Link>.</p>
    </>
  );
}

const CHECK_ICON = { ok: Check, wait: LoaderCircle, bad: CircleX, unknown: Circle } as const;
const CHECK_WORD = { ok: 'done', wait: 'in progress', bad: 'needs attention', unknown: 'not checked yet' } as const;

function Checks({ rows }: { rows: CheckRow[] }) {
  return (
    <ul className={styles.checks}>
      {rows.map((r) => (
        <li key={r.key} data-state={r.state}>
          <Icon icon={CHECK_ICON[r.state]} />
          <span>{r.label}<span className={ui.srOnly}>, {CHECK_WORD[r.state]}</span></span>
          {r.hint ? <span className={styles.hint}>{r.hint}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function GetCode({ pair, now }: { pair: ReturnType<typeof usePairing>; now: number }) {
  const { phase, status, busy, problem } = pair;
  const code = useRef<HTMLParagraphElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // The pressed button is replaced by the code (or the other way round): keep keyboard focus in this step.
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current || busy) return;
    pressed.current = false;
    (phase === 'pairing' ? code.current : button.current)?.focus();
  }, [phase, busy, status?.code]);
  const press = (act: () => Promise<void>) => { pressed.current = true; void act(); };

  if (phase === 'pairing' && status) {
    const tries = status.wrongTriesLeft;
    return (
      <Step n={2} title="Type this code on each headset" state="current">
        <div className={styles.codeRow}>
          <p ref={code} className={styles.code} tabIndex={-1} key={status.code}>
            <span className={ui.srOnly}>Pairing code {status.code ? spokenCode(status.code) : ''}</span>
            <span aria-hidden="true">{[...(status.code ?? '')].map((c, i) => <span key={i} data-dash={c === '-' || undefined} style={{ animationDelay: `${i * 30}ms` }}>{c}</span>)}</span>
          </p>
          <Ring left={secondsLeft(status, pair.receivedAtMs, now)} />
        </div>
        <p className={styles.quiet}>One code works for any number of headsets.</p>
        {tries !== undefined && tries < 5 ? <p className={styles.warn}>A wrong code was typed. {tries} {tries === 1 ? 'try' : 'tries'} left before this code closes.</p> : null}
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} disabled={busy !== null} onClick={() => press(pair.close)}>Close pairing</button>
          <button type="button" className={ui.linkButton} disabled={busy !== null} title="The code shown now stops working" onClick={() => press(pair.open)}>New code</button>
        </div>
        {problem ? <p className={styles.problem} role="alert">{problem}</p> : null}
      </Step>
    );
  }

  const usable = (phase === 'ready' || phase === 'closed') && status !== null;
  const blocked = usable && !status.pairingAvailable ? refusalText('network_not_24') : null;
  return (
    <Step n={2} title="Get a code" state={usable ? 'current' : 'next'}>
      {phase === 'closed' && status ? <p className={styles.closed}>{closedText(status.closedReason)}</p> : null}
      <div className={styles.actions}>
        <button ref={button} type="button" className={styles.primary} disabled={!usable || blocked !== null || busy !== null} onClick={() => press(pair.open)}>
          {busy === 'opening' ? 'Getting a code…' : phase === 'closed' ? 'New code' : 'Pair headsets'}
        </button>
        <span className={styles.quiet}>{usable ? 'The code works for 10 minutes.' : 'Available when the laptop is ready.'}</span>
      </div>
      {blocked ?? problem ? <p className={styles.problem} role="alert">{blocked ?? problem}</p> : null}
    </Step>
  );
}

const R = 42;
const AROUND = 2 * Math.PI * R;
function Ring({ left }: { left: number }) {
  return (
    <div className={styles.ring} data-low={left <= 60 || undefined} role="timer" aria-label={`${countdown(left)} left`}>
      <svg viewBox="0 0 96 96" aria-hidden="true">
        <circle cx="48" cy="48" r={R} />
        <circle cx="48" cy="48" r={R} className={styles.ringLeft} strokeDasharray={AROUND} strokeDashoffset={AROUND * (1 - Math.min(1, left / WINDOW_S))} />
      </svg>
      <span aria-hidden="true">{countdown(left)}</span>
    </div>
  );
}

/** The four things to do in the headset, each with a small sketch of what its screen shows. */
function HeadsetSteps({ code }: { code: LabStatus['code'] }) {
  return (
    <ol className={styles.mini}>
      <li>
        <span className={styles.sketch} aria-hidden="true"><Icon icon={RectangleGoggles} /><span className={styles.field}>000000</span></span>
        <span>Put it on. On the login keypad, type <strong>000000</strong>.</span>
      </li>
      <li>
        <span className={styles.sketch} aria-hidden="true"><i /><span className={styles.menuItem}>Tutor pairing code</span><i /></span>
        <span>Under <strong>Virtual instructor</strong>, select <strong>Tutor pairing code</strong>.</span>
      </li>
      <li>
        <span className={styles.sketch} aria-hidden="true"><span className={styles.field}>{code ?? '•••-••••••'}</span><span className={styles.press}>Pair tutor</span></span>
        <span>Type the 9 digits, then select <strong>Pair tutor</strong>.</span>
      </li>
      <li>
        <span className={styles.sketch} aria-hidden="true"><Icon icon={Mic} /><span className={styles.press}>Allow</span></span>
        <span><strong>Allow</strong> the microphone.</span>
      </li>
    </ol>
  );
}

function Help() {
  return (
    <details className={`${ui.strip} ${styles.help}`}>
      <summary><span className={ui.stripTitle}>What the headset says, and what to do</span></summary>
      <div className={styles.helpBody}>
        <dl>
          {HEADSET_HELP.map((h) => <div key={h.says}><dt>{h.says}</dt><dd>{h.means}</dd></div>)}
        </dl>
        <p>Headsets stay paired from one participant to the next. Pair again when the date at the top has passed, when the laptop's address changes, or when a headset says “Pairing expired” or “Laptop not found”.</p>
        <p>First time on this laptop? Follow WI-FI PAIRING in START_HERE.txt, in the tutor folder, to set up the network and firewall.</p>
      </div>
    </details>
  );
}
