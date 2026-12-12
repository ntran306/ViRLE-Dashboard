// "Publish summary for viewers" (D5), next to Freeze dataset on the Overview. Builds the aggregate summary of every
// study session with no other filters (src/model/summary.ts: aggregates only, small cells suppressed), shows what is
// written, and writes dashboard/summary/latest + a write-once history entry (src/data/summary.ts). Viewers
// (dashboardViewers/) read only that. Hidden while signed out or while the database refuses to read
// dashboard/summary (the viewer rules are not published yet), like Freeze dataset.
import { Users } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useData } from '../data/useData.ts';
import { useFlags } from '../flags/FlagsContext.ts';
import flagStyles from '../flags/flags.module.css';
import { fmtDateTime } from '../lib/format.ts';
import { buildSummary, summaryJson, type Cell, type SummaryBody } from '../model/summary.ts';
import { getAnalysis } from '../state/analysis.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { DEFAULT_VIEW } from '../state/url.ts';
import { useStatusOverrides } from '../status/StatusContext.ts';
import { useSummary } from '../viewer/useSummary.ts';
import { APP_VERSION, RULES_VERSION } from '../version.ts';
import dl from './Download.module.css';
import { Icon } from './Icon.tsx';
import ui from './ui.module.css';

interface Plan { body: SummaryBody; json: string; suppressed: number; cells: number }

function countCells(v: unknown, acc = { cells: 0, suppressed: 0 }): typeof acc {
  if (Array.isArray(v)) v.forEach((x) => countCells(x, acc));
  else if (v && typeof v === 'object') {
    if ('suppressed' in v) { acc.cells++; if ((v as Cell).suppressed) acc.suppressed++; }
    else Object.values(v).forEach((x) => countCells(x, acc));
  }
  return acc;
}

export function PublishSummary() {
  const a = useAnalysis();
  const data = useData();
  const { flags } = useFlags();
  const { overrides } = useStatusOverrides();
  const summary = useSummary();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (summary.status === 'off' || summary.readDenied) return null;

  const offline = summary.mode === 'firebase' && data.live?.connection !== 'online';
  const blocker = summary.status === 'loading' ? 'Loading the published summary…'
    : summary.status === 'error' ? summary.error ?? 'The published summary could not be loaded.'
      : offline ? 'Offline: the summary can be published once the connection is back.' : null;
  const last = summary.latest;

  const open = () => {
    setError(null);
    setDone(false);
    setPlan(null);
    dialog.current?.showModal();
    try {
      // The Overview's default view (study sessions, no filters), whatever filters are on screen.
      const base = getAnalysis(a.dataset, DEFAULT_VIEW, a.config, flags, overrides);
      const body = buildSummary(base, a.config, flags);
      setPlan({ body, json: summaryJson(body), ...countCells(body) });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const close = () => { if (!busy) dialog.current?.close(); };
  const save = async () => {
    if (!plan || blocker) return;
    setBusy(true);
    setError(null);
    try {
      await summary.publish({ dashboardVersion: APP_VERSION, rulesVersion: RULES_VERSION, json: plan.json });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const t = plan?.body.totals;

  return (
    <span className={dl.menu} data-export-skip>
      <button type="button" className={dl.exportAll} onClick={open}
        title="Publish the Overview's totals and charts (no individual sessions) for viewer accounts">
        <Icon icon={Users} />Publish summary for viewers
        <span className={ui.meta}> · {last ? `last ${fmtDateTime(last.atMs)}` : 'never published'}</span>
      </button>
      <dialog ref={dialog} className={flagStyles.dialog} aria-labelledby={titleId} onCancel={(e) => { if (busy) e.preventDefault(); }}
        style={{ width: 'min(640px, calc(100vw - 32px))' }}>
        <h2 id={titleId}>Publish summary for viewers</h2>
        <p className={ui.note}>
          Viewer accounts (advisors, evaluators) see <strong>only this summary</strong>: totals, the module funnel, pre → post
          by module, the flow chart and % correct per question, over <strong>every study session</strong> (no other filters).
          No run or participant IDs, no dates finer than a day; any figure from fewer than {a.config.smallN} people is hidden.
        </p>
        {plan && t ? (
          <div className={flagStyles.writes}>
            {summary.mode === 'fixture' ? (
              <>Fixture data: the summary is kept in this tab only. Nothing is written anywhere.<br /></>
            ) : (
              <>Replaces <code>dashboard/summary/latest</code> and adds a write-once copy under <code>dashboard/summaryHistory/</code> (nothing is deleted):<br /></>
            )}
            <code>by</code> {summary.email ?? '(your email)'}<br />
            <code>dashboardVersion</code> {APP_VERSION} · <code>rulesVersion</code> {RULES_VERSION}<br />
            <code>json</code> {t.participants.suppressed ? `< ${plan.body.smallN}` : t.participants.value} participants, {t.sessions.suppressed ? `< ${plan.body.smallN}` : t.sessions.value} sessions,
            {' '}{plan.body.questions.length} questions · {plan.suppressed} of {plan.cells} figures hidden (n &lt; {plan.body.smallN}) · {plan.json.length.toLocaleString()} characters
          </div>
        ) : !error ? <p className={ui.meta}>Preparing…</p> : null}
        {last ? <p className={ui.meta}>Last published {fmtDateTime(last.atMs)} by {last.by} (dashboard {last.dashboardVersion}).</p> : null}
        {done ? <p role="status">Published. Viewers see it on their next load.</p> : null}
        {error ? <p className={flagStyles.error} role="alert">{error}</p> : null}
        {blocker && !error ? <p className={ui.meta} role="status">{blocker}</p> : null}
        <div className={flagStyles.actions}>
          <button type="button" className={flagStyles.secondary} onClick={close} disabled={busy}>Close</button>
          <button type="button" className={flagStyles.primary} onClick={() => void save()} disabled={busy || !plan || blocker !== null || done}>
            {busy ? 'Publishing…' : 'Publish now'}
          </button>
        </div>
      </dialog>
    </span>
  );
}
