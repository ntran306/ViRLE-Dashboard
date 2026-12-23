// V27 path view (DEV_TASKS D7): a Sankey of scene → scene steps in one module (Module page) or module → module steps
// M0 → M4 (Overview). Counts from pathLinks (src/model/paths.ts); d3-sankey only lays the forward links out, the marks
// are plain SVG in the colour tokens (§5a.2), so the Download menu's PNG/SVG resolve them like every other chart.
// Repeats of a scene are a "↻ n" count on its node, steps back to an earlier scene a "↩ n" (and table rows): neither is
// a band, which keeps the layout acyclic. Click a band → Sessions narrowed to those runs (`?path=<key>`).
import { sankey, sankeyJustify, sankeyLinkHorizontal, type SankeyLink, type SankeyNode } from 'd3-sankey';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { ChartCard } from '../components/ChartCard.tsx';
import type { Column } from '../components/DataTable.tsx';
import { useHoverTip } from '../components/HoverTip.tsx';
import ui from '../components/ui.module.css';
import { fmtPct } from '../lib/format.ts';
import { PATH_END, PATH_NEXT, pathKey, pathLinks, pathRows, type PathLink, type PathLinks, type PathNode, type PathRow, type PathScope } from '../model/paths.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useLinkTo } from '../state/url.ts';
import styles from './paths.module.css';

const W = 1000;
const RIGHT = 120;          // room for the sink labels right of the last column
const NODE_W = 12;
const PAD = 34;             // vertical gap between nodes in a column: fits the two label lines
const ROW_H = 72;           // height per node of the fullest column
const MIN_H = 260, MAX_H = 660;
const TOP = 12, BOTTOM = 26;  // label room: two lines centred on a node can reach ~20 px past a thin node at an edge
const CHAR_W = 6.1;         // ≈ width of one 12 px semibold character (measured ≈ 5.7), for clipping labels to their column

type N = SankeyNode<{ id: string; node: PathNode }, { link: PathLink }>;
type L = SankeyLink<{ id: string; node: PathNode }, { link: PathLink }>;

interface Layout { nodes: N[]; links: L[]; height: number; colGap: number }

function layout(p: PathLinks): Layout {
  const fwd = p.links.filter((l) => l.kind === 'forward');
  const linked = new Set(fwd.flatMap((l) => [l.source, l.target]));
  const run = (height: number) => sankey<{ id: string; node: PathNode }, { link: PathLink }>()
    .nodeId((d) => d.id).nodeAlign(sankeyJustify).nodeWidth(NODE_W).nodePadding(PAD)
    .nodeSort((a, b) => a.node.order - b.node.order)
    .extent([[1, TOP], [W - RIGHT, height - BOTTOM]])({
      // A node with no forward band (only a back step or a repeat) still gets a height from its visits.
      nodes: p.nodes.map((node) => ({ id: node.id, node, ...(linked.has(node.id) ? {} : { fixedValue: node.visits }) })),
      links: fwd.map((link) => ({ source: link.source, target: link.target, value: link.moves, link })),
    });
  const first = run(400);
  const perCol = new Map<number, number>();
  // Columns by x (d3-sankey's `layer` is not in its types).
  for (const n of first.nodes) { const c = Math.round(n.x0 ?? 0); perCol.set(c, (perCol.get(c) ?? 0) + 1); }
  const height = Math.min(MAX_H, Math.max(MIN_H, Math.max(1, ...perCol.values()) * ROW_H));
  const g = run(height);
  const cols = perCol.size;
  return { nodes: g.nodes, links: g.links, height, colGap: cols > 1 ? (W - RIGHT - NODE_W) / (cols - 1) : W };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const clipTo = (s: string, chars: number) => (s.length <= chars ? s : `${s.slice(0, Math.max(1, chars - 1))}…`);
const colorOf = (n: PathNode) => (n.module ? `var(--mod-${n.module})` : 'var(--neutral-ink)');

function scopeText(scope: PathScope): string { return scope === 'modules' ? 'with a scene visit' : `who started ${scope}`; }

function nodeTip(nd: PathNode, p: PathLinks): string {
  const lines = [nd.label];
  if (nd.kind === 'end' || nd.kind === 'next') {
    lines.push(`${plural(nd.sessions, 'session')} (${fmtPct((100 * nd.sessions) / (p.n || 1))} of ${p.n} ${scopeText(p.scope)})`);
  } else {
    lines.push(`${plural(nd.sessions, 'session')} (${fmtPct((100 * nd.sessions) / (p.n || 1))}) · ${plural(nd.visits, p.scope === 'modules' ? 'stint' : 'visit')}`);
    if (nd.repeats) lines.push(`↻ repeated right away ${plural(nd.repeats, 'time')} by ${plural(nd.repeatSessions, 'session')}`);
    if (nd.back) lines.push(`↩ went back to an earlier ${p.scope === 'modules' ? 'module' : 'scene'} ${plural(nd.back, 'time')} (${plural(nd.backSessions, 'session')})`);
    lines.push(nd.kind === 'module' ? 'Click to open this module' : 'Click to list the sessions that visited it');
  }
  return lines.join('\n');
}

function linkTip(l: PathLink, p: PathLinks, label: (id: string) => string): string {
  return [
    `${label(l.source)} → ${label(l.target)}`,
    `${plural(l.sessions, 'session')} · ${fmtPct(l.pct)} of ${p.n} ${scopeText(p.scope)}`,
    ...(l.moves !== l.sessions ? [`${plural(l.moves, 'step')} in all`] : []),
    'Click to list these sessions',
  ].join('\n');
}

/** The SVG: bands (with ≥ 24 px hit targets), nodes, labels with the ↻ / ↩ counts. */
function SankeySvg({ p, onLink, onNode }: { p: PathLinks; onLink: (l: PathLink) => void; onNode: (n: PathNode) => void }) {
  const { nodes, links, height, colGap } = useMemo(() => layout(p), [p]);
  const { bind } = useHoverTip();
  /** The band under the pointer, or the node: then every band in and out of it. */
  const [hot, setHot] = useState<string | null>(null);
  const path = sankeyLinkHorizontal<{ id: string; node: PathNode }, { link: PathLink }>();
  const label = (id: string) => p.nodes.find((x) => x.id === id)?.label ?? id;
  const keyOf = (l: PathLink) => `${l.source}\u0000${l.target}`;
  const activate = (fn: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };
  // Thin bands on top, so each keeps its own hover target where bands overlap.
  const hits = [...links].sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  const maxChars = Math.max(8, Math.floor((colGap - NODE_W - 14) / CHAR_W));

  return (
    <>
      <svg viewBox={`0 0 ${W} ${height}`} width={W} height={height} className={styles.svg} role="group" aria-label={`Path view: ${p.links.length} steps between ${p.nodes.length} nodes`}>
        <g className={styles.bands}>
          {links.map((l) => {
            const src = l.source as N;
            return (
              <path
                key={keyOf(l.link)} d={path(l) ?? undefined} className={styles.band}
                data-hot={hot === keyOf(l.link) || hot === src.node.id || hot === l.link.target || undefined}
                stroke={colorOf(src.node)} strokeWidth={Math.max(1, l.width ?? 1)}
              />
            );
          })}
        </g>
        <g>
          {hits.map((l) => {
            const k = keyOf(l.link);
            const tipH = bind(linkTip(l.link, p, label));
            return (
              <path
                key={k} d={path(l) ?? undefined} className={styles.hit} strokeWidth={Math.max(24, l.width ?? 1)}
                role="link" tabIndex={0} aria-label={`${linkTip(l.link, p, label).replace(/\n/g, '. ')}`}
                onClick={() => onLink(l.link)} onKeyDown={activate(() => onLink(l.link))}
                onPointerMove={(e) => { setHot(k); tipH.onPointerMove(e); }}
                onPointerLeave={() => { setHot(null); tipH.onPointerLeave(); }}
                onFocus={(e) => { setHot(k); tipH.onFocus(e); }}
                onBlur={() => { setHot(null); tipH.onBlur(); }}
              />
            );
          })}
        </g>
        {nodes.map((n) => {
          const nd = n.node;
          const x0 = n.x0 ?? 0, x1 = n.x1 ?? 0, y0 = n.y0 ?? 0, y1 = n.y1 ?? 0;
          const sink = nd.kind === 'end' || nd.kind === 'next';
          const marks = [nd.repeats ? `↻ ${nd.repeats}` : '', nd.back ? `↩ ${nd.back}` : ''].filter(Boolean).join('  ');
          const clickable = !sink;
          const nodeH = bind(nodeTip(nd, p));
          const y = (y0 + y1) / 2;
          return (
            <g
              key={nd.id} className={clickable ? styles.node : undefined}
              {...(clickable ? { role: 'link', tabIndex: 0, onClick: () => onNode(nd), onKeyDown: activate(() => onNode(nd)), 'aria-label': nodeTip(nd, p).replace(/\n/g, '. ') } : { 'aria-label': nodeTip(nd, p).replace(/\n/g, '. ') })}
              onPointerMove={(e) => { setHot(nd.id); nodeH.onPointerMove(e); }} onPointerLeave={() => { setHot(null); nodeH.onPointerLeave(); }}
              onFocus={(e) => { setHot(nd.id); nodeH.onFocus(e); }} onBlur={() => { setHot(null); nodeH.onBlur(); }}
            >
              <rect x={x0} y={y0} width={x1 - x0} height={Math.max(2, y1 - y0)} rx={2} fill={colorOf(nd)} />
              <rect x={x0 - 6} y={Math.min(y0, y - 12)} width={x1 - x0 + 12} height={Math.max(24, y1 - y0)} fill="transparent" />
              <text x={x1 + 6} y={y} className={styles.label}>
                <tspan className={styles.name} dy="-0.15em">{sink ? nd.label : clipTo(nd.label, maxChars)}</tspan>
                <tspan x={x1 + 6} dy="1.25em" className={styles.sub}>
                  {`n ${nd.sessions}`}{marks ? <tspan className={styles.marks}>{`  ${marks}`}</tspan> : null}
                </tspan>
              </text>
            </g>
          );
        })}
      </svg>
    </>
  );
}

const KIND_LABEL: Record<PathRow['kind'], string> = {
  'next scene': 'next scene', 'next module': 'next module', back: '↩ back', repeat: '↻ repeat', end: 'end of session',
};

export function PathSankey({ scope, subtitle }: { scope: PathScope; subtitle: string }) {
  const a = useAnalysis();
  const navigate = useNavigate();
  const to = useLinkTo();
  const p = useMemo(() => pathLinks(a.sessions, a.config, scope), [a.sessions, a.config, scope]);
  const rows = useMemo(() => pathRows(p), [p]);
  const openLink = (l: PathLink) => navigate(to('/sessions', { path: pathKey(scope, l.source, l.target) }));
  const openNode = (n: PathNode) => {
    if (n.kind === 'module' && n.module) navigate(to(`/modules/${n.module}`));
    else if (n.kind === 'scene' && n.module) navigate(to('/sessions', { module: n.module, scene: n.id }));
  };
  const columns: Column<PathRow>[] = [
    { key: 'from', label: 'From', value: (r) => r.from },
    { key: 'to', label: 'To', value: (r) => r.to },
    { key: 'kind', label: 'Step', value: (r) => KIND_LABEL[r.kind], csv: (r) => r.kind },
    {
      key: 'sessions', label: 'Sessions', value: (r) => r.sessions, num: true, small: (r) => r.sessions < a.config.smallN,
      render: (r) => <Link to={to('/sessions', { path: r.key })} className={ui.textLink}>{r.sessions}</Link>,
    },
    { key: 'pct', label: `% of ${p.n}`, value: (r) => r.pct, render: (r) => fmtPct(r.pct), num: true },
    { key: 'moves', label: 'Steps', title: 'Times the step was made (a session can make it more than once): the band width', value: (r) => r.moves, num: true },
  ];
  const title = scope === 'modules' ? 'How do participants move from module to module?' : `How do participants move through ${scope}?`;
  const ends = p.nodes.some((n) => n.id === PATH_END), next = p.nodes.some((n) => n.id === PATH_NEXT);
  const legend = (
    <span className={styles.legend}>
      Band width = steps · <b>↻ n</b> repeated the same {scope === 'modules' ? 'module' : 'scene'} right away · <b>↩ n</b> went back to an earlier one (table)
      {next ? ' · Next module = went on to another module' : ''}{ends ? ' · End of session = the last visit of the session' : ''} · click a band to list its sessions
    </span>
  );
  return (
    <ChartCard
      id={scope === 'modules' ? 'v27-modules' : `v27-${scope}`} title={title} subtitle={subtitle} n={p.n} nUnit="session" wide legend={legend}
      table={{ columns, rows, rowKey: (r) => r.key }}
    >
      <div className={styles.wrap}>
        <SankeySvg p={p} onLink={openLink} onNode={openNode} />
      </div>
    </ChartCard>
  );
}
