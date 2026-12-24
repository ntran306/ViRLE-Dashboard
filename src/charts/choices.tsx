// V29: which scenes people chose, over the sessions in view. One row per module, its steps left to right; a choice (M1
// trade, M3 task, M4 scenario) lists every option. Plain HTML like the path of one session (V28), so it stacks on phones
// and exports. A box opens the sessions behind it (`?step=<key>` on Sessions).
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { ChartCard, Swatch } from '../components/ChartCard.tsx';
import type { Column } from '../components/DataTable.tsx';
import { useHoverTip } from '../components/HoverTip.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmtPct } from '../lib/format.ts';
import { chosenPaths, opened, type ChosenBox, type ChosenPath, type ChosenStep } from '../model/choices.ts';
import { moduleDef, moduleLabel, type ModuleId } from '../model/index.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useLinkTo } from '../state/url.ts';
import path from './sessionPath.module.css';
import styles from './choices.module.css';

const sessionsText = (n: number): string => `${n} ${n === 1 ? 'session' : 'sessions'}`;

function boxTip(b: ChosenBox, step: ChosenStep, p: ChosenPath): string {
  const n = opened(b).length;
  const facts = [
    b.runs.done.length ? `${b.runs.done.length} finished` : '', b.runs.left.length ? `${b.runs.left.length} left before finishing` : '',
    b.runs.running.length ? `${b.runs.running.length} playing now` : '',
  ].filter(Boolean).join(', ');
  return [
    `${p.module} · ${step.label}${b === step ? '' : `: ${b.label}`}`,
    `${n} of ${sessionsText(p.runIds.length)} opened it${facts ? `: ${facts}` : ''}`,
    b.runs.pickedOnly.length ? `${b.runs.pickedOnly.length} picked it but never opened it` : '',
    b.runs.notRecorded.length ? `${b.runs.notRecorded.length} not recorded by their app version` : '',
    n ? 'Click to list these sessions' : '',
  ].filter(Boolean).join('\n');
}

interface Row { path: ChosenPath; step: ChosenStep; box: ChosenBox }
const COLUMNS: Column<Row>[] = [
  { key: 'module', label: 'Module', value: (r) => `${r.path.module}${r.path.old ? ' (older version)' : ''}` },
  { key: 'step', label: 'Step', value: (r) => r.step.label },
  { key: 'option', label: 'Option', value: (r) => (r.box === r.step ? '' : r.box.label) },
  { key: 'sessions', label: 'Sessions', value: (r) => opened(r.box).length, num: true },
  { key: 'share', label: '% of the module’s sessions', value: (r) => share(r.box, r.path), render: (r) => fmtPct(share(r.box, r.path)), num: true },
  { key: 'done', label: 'Finished', value: (r) => r.box.runs.done.length, num: true },
  { key: 'left', label: 'Left before finishing', value: (r) => r.box.runs.left.length, num: true },
  { key: 'running', label: 'Playing now', value: (r) => r.box.runs.running.length, num: true },
  { key: 'picked', label: 'Picked, never opened', value: (r) => r.box.runs.pickedOnly.length, num: true },
  { key: 'notRecorded', label: 'Not recorded', value: (r) => r.box.runs.notRecorded.length, num: true },
];
const share = (b: ChosenBox, p: ChosenPath): number | null => (p.runIds.length ? (100 * opened(b).length) / p.runIds.length : null);

export function ChosenScenes({ modules, subtitle }: { modules: readonly ModuleId[]; subtitle: string }) {
  const a = useAnalysis();
  const to = useLinkTo();
  const { bind } = useHoverTip();
  const paths = modules.flatMap((m) => chosenPaths(a.sessions, a.config, m));
  const rows = paths.flatMap((p) => p.steps.flatMap((step): Row[] => [{ path: p, step, box: step }, ...step.options.map((box) => ({ path: p, step, box }))]));
  const seen = new Set(paths.flatMap((p) => p.runIds));

  const face = (b: ChosenBox, step: ChosenStep, p: ChosenPath) => {
    const n = opened(b).length;
    const tip = boxTip(b, step, p);
    const width = (k: number) => `${p.runIds.length ? (100 * k) / p.runIds.length : 0}%`;
    const inside = (
      <>
        <span className={styles.name}><span>{b.label}</span><strong>{n || !step.runs.notRecorded.length ? n : '–'}</strong></span>
        <span className={styles.track} aria-hidden="true">
          <span className={styles.done} style={{ width: width(b.runs.done.length) }} />
          <span className={styles.left} style={{ width: width(b.runs.left.length + b.runs.running.length) }} />
        </span>
        {b.runs.notRecorded.length ? <span className={styles.aside}>{b.runs.notRecorded.length} not recorded</span> : null}
      </>
    );
    return n ? (
      <Link key={b.key} to={to('/sessions', { step: b.key })} className={styles.box} aria-label={tip} {...bind(tip)}>{inside}</Link>
    ) : <div key={b.key} role="img" className={`${styles.box} ${styles.none}`} aria-label={tip} {...bind(tip)}>{inside}</div>;
  };

  return (
    <ChartCard
      id="V29" wide title="Which scenes did people choose?" subtitle={subtitle} n={seen.size} nUnit="session"
      table={{ columns: COLUMNS, rows: seen.size ? rows : [], rowKey: (r) => r.box.key }}
      legend={<>
        <Swatch color="var(--state-done-fill)" label="finished" />
        <Swatch color="var(--state-left-fill)" label="opened, not finished" />
        <span>number = sessions that opened it · bar = share of the module’s sessions</span>
      </>}
    >
      <div className={path.path}>
        {paths.map((p) => (
          <div key={`${p.module}${p.old}`} className={path.module} role="group" aria-label={moduleLabel(a.config, p.module)} style={{ borderLeftColor: `var(--mod-${p.module})` }}>
            <div className={path.moduleName}>
              <strong>{p.module}</strong><span>{p.old ? 'Older version' : moduleDef(a.config, p.module)?.subtitle}</span>
              <span>{sessionsText(p.runIds.length)}{p.steps.some((s) => s.options.length) ? '' : ', same scenes for everyone'}</span>
            </div>
            <div className={path.steps}>
              {p.steps.map((step, i) => (
                <div key={step.key} className={path.step}>
                  {i ? <Icon icon={ArrowRight} size={14} className={path.arrow} /> : <span className={path.arrow} />}
                  {step.options.length ? (
                    <div className={styles.choice}>
                      <span className={styles.choiceName}>{step.label}</span>
                      {step.options.map((o) => face(o, step, p))}
                      {step.several.length ? <span className={styles.aside}>{step.several.length} played more than one</span> : null}
                    </div>
                  ) : face(step, step, p)}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </ChartCard>
  );
}
