// The viewer summary's flow counts in the FlowCounts shape FlowSvg draws (D5). Suppressed counts become NaN, which
// the viewer page's FlowText writes as "< 3". No run IDs: the summary has none to give.
import type { ExcludedBox, FlowBox, FlowBoxKey, FlowCounts } from '../model/flow.ts';
import type { Cell, SummaryBody, SummaryFlowBox } from '../model/summary.ts';

const num = (c: Cell): number => (c.suppressed ? Number.NaN : c.value ?? 0);

/** The summary's flow counts in the FlowCounts shape FlowSvg draws (no run IDs: there are none to give). */
export function summaryFlow(s: SummaryBody): FlowCounts {
  const box = (b: SummaryFlowBox): FlowBox => ({ key: b.key as FlowBoxKey, label: b.label, participants: num(b.participants), runs: num(b.runs), runIds: [] });
  const excluded: ExcludedBox[] = s.flow.excluded.map((b) => ({ ...box(b), reason: b.reason, ruleReasons: b.ruleReasons.map((r) => ({ reason: r.reason, runs: num(r.runs) })) }));
  return {
    kept: false, surveysLoaded: false, surveysOnly: null,
    enrolled: box(s.flow.enrolled), notStarted: box(s.flow.notStarted), started: box(s.flow.started),
    excluded, excludedTotal: { participants: num(s.flow.excludedTotal.participants), runs: num(s.flow.excludedTotal.runs) },
    included: box(s.flow.included), completed: s.flow.completed.map(box), analyzed: s.flow.analyzed.map(box),
  };
}
