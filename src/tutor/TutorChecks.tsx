import { useMemo, useSyncExternalStore } from 'react';
import { tutorEvents } from '../data/tutorEvents.ts';
import { hasTutor, tutorChecks } from '../model/index.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import ui from '../components/ui.module.css';

const plural = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;

/** What doesn't add up in the tutor events this tab has read so far; nothing when all is well. */
export function TutorChecks() {
  const a = useAnalysis();
  const { runs } = useSyncExternalStore(tutorEvents.subscribe, tutorEvents.get);
  const c = useMemo(() => tutorChecks(runs.values(), (id) => { const s = a.byRunId(id); return s !== undefined && hasTutor(s); }), [runs, a]);
  const lines = [
    c.unflaggedRuns.length ? `Tutor events on a run without the llmAssistant flag: ${plural(c.unflaggedRuns.length, 'run')} (${c.unflaggedRuns.slice(0, 5).join(', ')}${c.unflaggedRuns.length > 5 ? ', …' : ''}). Not counted on the Tutor page.` : null,
    c.unknownValues ? `${plural(c.unknownValues, 'question')} with a status or ending this dashboard doesn’t know. Left out of the failure rate.` : null,
    c.unmatchedRatings ? `${plural(c.unmatchedRatings, 'rating')} that match no question in the same scene, or a confidence outside 1 to 7. Not counted.` : null,
    c.badCounts ? `${plural(c.badCounts, 'question')} with token counts that can’t be right. Left out of the cost.` : null,
    c.unpriced.length ? `No price set for: ${c.unpriced.join(', ')}. Those questions are left out of the cost (src/config/tutorPrices.json).` : null,
  ].filter((x): x is string => x !== null);
  if (!lines.length) return null;
  return (
    <section className={ui.group} aria-label="Tutor data checks">
      <h3 className={ui.groupTitle}>AI tutor events ({plural(runs.size, 'session')} read in this tab)</h3>
      <ul className={ui.note}>{lines.map((l) => <li key={l}>{l}</li>)}</ul>
    </section>
  );
}
