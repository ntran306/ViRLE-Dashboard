// V26 participant flow chart (DEV_TASKS C3): vertical CONSORT layout in plain SVG, grey/black only, so the PNG/SVG
// doubles as a draft for the paper. Counts come from flowCounts (src/model/flow.ts), live, nothing typed by hand.
// Every box is a link to the Sessions list narrowed to its runs (`?flow=<box key>`); excluded boxes also turn on
// Show dev trials, since those runs are hidden otherwise.
import { useMemo, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ChartCard } from '../components/ChartCard.tsx';
import type { Column } from '../components/DataTable.tsx';
import { flowRows, type FlowBox, type FlowCounts, type FlowRow } from '../model/flow.ts';
import { reasonLabel } from '../model/studyFilter.ts';
import type { DevTrialReason } from '../model/studyFilter.ts';
import { runsTextDefault, type FlowText } from './flowText.ts';
import type { StudyFilterConfig } from '../model/types.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useLinkTo } from '../state/url.ts';
import { useFlowCounts } from './useFlowCounts.ts';
import styles from './flow.module.css';

const W = 720;
const MAIN_X = 40, MAIN_W = 300;                // main column
const SIDE_X = 410, SIDE_W = W - 410 - 2;      // exclusions / side notes
const BOX_H = 50;
const GAP = 34;
const COL_GAP = 10;
const COL_W = (W - 2 - COL_GAP * 4) / 5;
const LINE = 15;


interface Hit { box: FlowBox; dev: boolean }

function BoxShape({ x, y, w, h, title, lines, hit, onOpen, dashed, side, right, notes = [] }: {
  x: number; y: number; w: number; h: number; title: string; lines: string[]; hit?: Hit; onOpen?: (h: Hit) => void; dashed?: boolean; side?: boolean;
  /** Count at the right of the title line. */ right?: string;
  /** Small grey lines under the title (rule reasons). */ notes?: string[];
}) {
  const open = hit && onOpen ? () => onOpen(hit) : undefined;
  const key = (e: KeyboardEvent) => { if (open && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); } };
  const label = `${title}: ${[right, ...lines, ...notes].filter(Boolean).join(', ')}`;
  return (
    <g
      className={open ? styles.box : undefined} transform={`translate(${x},${y})`}
      {...(open ? { role: 'link', tabIndex: 0, onClick: open, onKeyDown: key, 'aria-label': `${label}. Open these sessions` } : { 'aria-label': label })}
    >
      <title>{open ? `${label}. Click to list these sessions.` : label}</title>
      <rect width={w} height={h} rx={3} className={side ? styles.sideRect : styles.rect} strokeDasharray={dashed ? '4 3' : undefined} />
      <text x={10} y={19} className={styles.title}>{title}</text>
      {right ? <text x={w - 10} y={19} textAnchor="end" className={styles.count}>{right}</text> : null}
      {lines.map((l, i) => <text key={i} x={10} y={19 + LINE * (i + 1)} className={styles.line}>{l}</text>)}
      {notes.map((l, i) => <text key={`n${i}`} x={18} y={33 + i * 13} className={styles.small}>{l}</text>)}
    </g>
  );
}

function Arrow({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  // Straight segment + a filled head (no <marker>, so the PNG/SVG export keeps it).
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const hx = (d: number, s: number) => x2 - 7 * Math.cos(ang) + s * d * Math.sin(ang);
  const hy = (d: number, s: number) => y2 - 7 * Math.sin(ang) - s * d * Math.cos(ang);
  return (
    <g className={styles.arrow}>
      <line x1={x1} y1={y1} x2={x2 - 6 * Math.cos(ang)} y2={y2 - 6 * Math.sin(ang)} />
      <polygon points={`${x2},${y2} ${hx(3.5, 1)},${hy(3.5, 1)} ${hx(3.5, -1)},${hy(3.5, -1)}`} />
    </g>
  );
}

/** The SVG alone (also used by the one-page summary). `onOpen` absent = no links (print). */
export function FlowSvg({ flow, config, onOpen, width, text }: { flow: FlowCounts; config: StudyFilterConfig | null | undefined; onOpen?: (h: Hit) => void; width?: number; text?: FlowText }) {
  const runsText = text?.box ?? runsTextDefault;
  const ruleText = text?.rule ?? ((r: { reason: DevTrialReason; runs: number }) => `${reasonLabel(r.reason, config)}: ${r.runs} run${r.runs === 1 ? '' : 's'}`);
  const mainCx = MAIN_X + MAIN_W / 2;
  let y = 0;
  const parts: ReactNode[] = [];

  // Enrolled (+ surveys-only side note).
  const yEnrolled = y;
  parts.push(<BoxShape key="enrolled" x={MAIN_X} y={y} w={MAIN_W} h={BOX_H} title="Enrolled" lines={[runsText(flow.enrolled)]} hit={{ box: flow.enrolled, dev: false }} onOpen={onOpen} />);
  if (flow.surveysOnly) {
    parts.push(<BoxShape key="surveys" x={SIDE_X} y={y} w={SIDE_W} h={BOX_H} side dashed title="Surveys only (no run)" lines={[`${flow.surveysOnly.participants} participant ID${flow.surveysOnly.participants === 1 ? '' : 's'} · check the IDs`]} />);
  }
  y += BOX_H + GAP;

  // No scene visit (side), only when there is one.
  if (flow.notStarted.runs > 0 || Number.isNaN(flow.notStarted.runs)) { // NaN: suppressed in the viewer summary
    const ySide = y - GAP / 2 - BOX_H / 2 + 6;
    parts.push(<line key="ns-l" x1={mainCx} x2={SIDE_X} y1={ySide + BOX_H / 2} y2={ySide + BOX_H / 2} className={styles.connector} />);
    parts.push(<BoxShape key="ns" x={SIDE_X} y={ySide} w={SIDE_W} h={BOX_H} side title="No scene visit" lines={[runsText(flow.notStarted)]} hit={{ box: flow.notStarted, dev: false }} onOpen={onOpen} />);
    y += BOX_H / 2;
  }
  parts.push(<Arrow key="a1" x1={mainCx} y1={yEnrolled + BOX_H} x2={mainCx} y2={y} />);

  // Started.
  const yStarted = y;
  parts.push(<BoxShape key="started" x={MAIN_X} y={y} w={MAIN_W} h={BOX_H} title="Started (≥ 1 scene visit)" lines={[runsText(flow.started)]} hit={{ box: flow.started, dev: false }} onOpen={onOpen} />);
  y += BOX_H + GAP / 2;

  // Excluded, one row per reason, in a side group.
  // Not kept: the model's excluded total (the viewer summary has one even when some reasons are suppressed).
  const total = flow.kept ? flow.excluded.reduce((n, b) => ({ participants: n.participants + b.participants, runs: n.runs + b.runs }), { participants: 0, runs: 0 }) : flow.excludedTotal;
  const rows = flow.excluded.map((b) => ({ b, extra: b.ruleReasons.map(ruleText) }));
  const head = 44;
  const groupH = head + rows.reduce((h, r) => h + 34 + r.extra.length * 13, 0) + 4;
  const yGroup = y;
  parts.push(<line key="ex-l" x1={mainCx} x2={SIDE_X} y1={yGroup + 22} y2={yGroup + 22} className={styles.connector} />);
  parts.push(
    <g key="ex-head">
      <rect x={SIDE_X} y={yGroup} width={SIDE_W} height={groupH} rx={3} className={styles.groupRect} strokeDasharray={flow.kept ? '4 3' : undefined} />
      <text x={SIDE_X + 10} y={yGroup + 19} className={styles.title}>{flow.kept ? 'Dev trials (kept: Show dev trials is on)' : 'Excluded'}</text>
      <text x={SIDE_X + 10} y={yGroup + 34} className={styles.line}>{runsText(total)}</text>
    </g>,
  );
  let yr = yGroup + head;
  for (const { b, extra } of rows) {
    const h = 30 + extra.length * 13;
    parts.push(
      <BoxShape
        key={b.key} x={SIDE_X + 8} y={yr} w={SIDE_W - 16} h={h} side title={b.label.replace(/^Excluded: /, '')} lines={[]}
        right={runsText(b)} notes={extra} hit={{ box: b, dev: true }} onOpen={onOpen}
      />,
    );
    yr += h + 4;
  }
  y = Math.max(yGroup + groupH, y + BOX_H) + GAP / 2;
  parts.push(<Arrow key="a2" x1={mainCx} y1={yStarted + BOX_H} x2={mainCx} y2={y} />);

  // Included.
  const yIncluded = y;
  parts.push(<BoxShape key="included" x={MAIN_X} y={y} w={MAIN_W} h={BOX_H} title={flow.kept ? 'Included (dev trials kept)' : 'Included'} lines={[runsText(flow.included)]} hit={{ box: flow.included, dev: false }} onOpen={onOpen} />);
  y += BOX_H + GAP;

  // Completed and analyzed per module, one column each.
  const yBus = yIncluded + BOX_H + GAP / 2;
  const colX = (i: number) => 1 + i * (COL_W + COL_GAP);
  parts.push(<line key="bus-v" x1={mainCx} x2={mainCx} y1={yIncluded + BOX_H} y2={yBus} className={styles.connector} />);
  parts.push(<line key="bus-h" x1={colX(0) + COL_W / 2} x2={colX(4) + COL_W / 2} y1={yBus} y2={yBus} className={styles.connector} />);
  const yCompleted = y;
  const yAnalyzed = y + BOX_H + GAP;
  flow.completed.forEach((b, i) => {
    const cx = colX(i) + COL_W / 2;
    const a = flow.analyzed[i];
    parts.push(
      <g key={b.key}>
        <Arrow x1={cx} y1={yBus} x2={cx} y2={yCompleted} />
        <BoxShape x={colX(i)} y={yCompleted} w={COL_W} h={BOX_H} title={`Completed ${b.key.slice(-2)}`} lines={[runsText(b)]} hit={{ box: b, dev: false }} onOpen={onOpen} />
        <Arrow x1={cx} y1={yCompleted + BOX_H} x2={cx} y2={yAnalyzed} />
        <BoxShape x={colX(i)} y={yAnalyzed} w={COL_W} h={BOX_H} title={`Analyzed ${a.key.slice(-2)}`} lines={[runsText(a)]} hit={{ box: a, dev: false }} onOpen={onOpen} />
      </g>,
    );
  });
  const H = yAnalyzed + BOX_H + 22;
  parts.push(
    <text key="foot" x={1} y={H - 4} className={styles.small}>
      Participants (runs). Analyzed = paired pre + post answers in that module (dashboard paired set).
    </text>,
  );

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={width ?? W} height={((width ?? W) / W) * H} className={styles.svg} role="group" aria-label="Participant flow chart">
      {parts}
    </svg>
  );
}

const COLUMNS: Column<FlowRow>[] = [
  { key: 'box', label: 'Box', value: (r) => r.box },
  { key: 'stage', label: 'Stage', value: (r) => r.stage },
  { key: 'participants', label: 'Participants', value: (r) => r.participants, num: true },
  { key: 'runs', label: 'Runs', value: (r) => r.runs, num: true },
  { key: 'note', label: 'Note', value: (r) => r.note },
];

export function FlowChart({ subtitle }: { subtitle: string }) {
  const a = useAnalysis();
  const flow = useFlowCounts(a);
  const navigate = useNavigate();
  const to = useLinkTo();
  const open = (h: Hit) => navigate(to('/sessions', { flow: h.box.key, ...(h.dev ? { dev: '1' } : {}) }));
  const rows = useMemo(() => flowRows(flow, (r) => reasonLabel(r, a.config.studyFilter)), [flow, a.config.studyFilter]);
  return (
    <ChartCard
      id="v26" title="How many people got from enrolment to analysis?" subtitle={subtitle} n={flow.started.participants} nUnit="participant" wide
      table={{ columns: COLUMNS, rows, rowKey: (r) => r.box }}
    >
      <div className={styles.wrap}>
        <FlowSvg flow={flow} config={a.config.studyFilter} onOpen={open} />
      </div>
    </ChartCard>
  );
}
