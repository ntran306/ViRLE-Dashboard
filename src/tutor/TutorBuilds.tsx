// "Do the app builds differ?": only when more than one build is in view. When the tutor speaks up by itself changes from
// build to build, so hints and costs of different builds are not alike.
import { DataTable } from '../components/DataTable.tsx';
import ui from '../components/ui.module.css';
import { fmtDate } from '../lib/format.ts';
import { costMissing, costUsd, type TutorBuild } from '../model/index.ts';
import { costText, TUTOR_DEFS, usdCell } from './tutorText.ts';

const each = (n: number, r: TutorBuild): string => `${n} (${(n / r.sessions).toFixed(1)} each)`;

export function TutorBuilds({ rows }: { rows: TutorBuild[] }) {
  if (rows.length < 2) return null;
  const costs = rows.some((r) => costUsd(r.cost) !== undefined);
  return (
    <section className={ui.card} aria-labelledby="tutor-builds-title">
      <h2 id="tutor-builds-title" className={ui.cardTitle}>Do the app builds differ?</h2>
      <p className={ui.cardSub}>Builds differ in when the tutor speaks up by itself. Pick one app build in the filters before comparing hints or costs. “each” = per session.</p>
      <DataTable<TutorBuild>
        rows={rows} rowKey={(r) => r.build} caption="Tutor use per app build" download={{ id: 'tutor-builds', title: 'AI tutor per app build' }}
        columns={[
          { key: 'build', label: 'App build', value: (r) => r.build },
          { key: 'first', label: 'First session', value: (r) => r.firstMs, render: (r) => <span className={ui.nowrap}>{fmtDate(r.firstMs)}</span>, csv: (r) => new Date(r.firstMs).toISOString() },
          { key: 'sessions', label: 'Sessions', value: (r) => r.sessions, num: true },
          { key: 'asked', label: 'Questions asked', value: (r) => r.asked, render: (r) => each(r.asked, r), num: true, title: TUTOR_DEFS.asked },
          { key: 'automatic', label: 'Automatic AI hints', value: (r) => r.automatic, render: (r) => each(r.automatic, r), num: true, title: TUTOR_DEFS.automatic },
          { key: 'hints', label: 'Hints on the panel', value: (r) => r.hints, render: (r) => each(r.hints, r), num: true, title: TUTOR_DEFS.hints },
          ...(costs ? [{ key: 'cost', label: 'Cost', value: (r: TutorBuild) => costUsd(r.cost), render: (r: TutorBuild) => costText(r.cost, r.cost.known + r.cost.noAi + costMissing(r.cost)), csv: (r: TutorBuild) => usdCell(costUsd(r.cost)), num: true, title: TUTOR_DEFS.cost }] : []),
        ]}
      />
    </section>
  );
}
