// Overview actions next to Export all:
//   Analysis export (B9)  one CSV row per participant × module, the sessions that pass the current filters
//                         (study only unless Show dev trials), virle_analysis_<YYYY-MM-DD>_<study|all>.csv
//   Freeze dataset (C5)   writes the analysis CSV of every study session (no other filters) with the dashboard and
//                         rules versions and the raw snapshot's SHA-256 to dashboard/frozen/, and lists the frozen
//                         datasets, each downloadable again byte for byte. Hidden while signed out or while the
//                         database refuses to read dashboard/frozen (rules not published), like Change label.
import { FileSpreadsheet, Snowflake } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import type { Frozen } from '../data/dashboardRecords.ts';
import { rawOf } from '../data/rawSnapshot.ts';
import { useData } from '../data/useData.ts';
import { csvBlob, saveBlob } from '../export/download.ts';
import { useExportMeta } from '../export/useExportMeta.ts';
import flagStyles from '../flags/flags.module.css';
import { buildFreezeInput, type FreezePlan } from '../frozen/freeze.ts';
import { useFrozen } from '../frozen/useFrozen.ts';
import { fmtDateTime } from '../lib/format.ts';
import { analysisCsv, analysisFileName, frozenFileName, groupByParticipant } from '../model/index.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { APP_VERSION, RULES_VERSION } from '../version.ts';
import dl from './Download.module.css';
import { SavedIcon } from './DownloadMenu.tsx';
import { Icon } from './Icon.tsx';
import ui from './ui.module.css';
import { useSavedFlag } from './useTableMotion.ts';

export function AnalysisExportButton() {
  const a = useAnalysis();
  const meta = useExportMeta();
  const [saved, markSaved] = useSavedFlag();
  const participants = useMemo(() => groupByParticipant(a.sessions).length, [a.sessions]);
  const run = () => {
    const csv = analysisCsv({ sessions: a.sessions, dashboardVersion: APP_VERSION, snapshotMs: meta.datasetMs });
    saveBlob(analysisFileName(Date.now(), a.filters.dev), csvBlob(csv));
    markSaved();
  };
  return (
    <button type="button" className={dl.exportAll} onClick={run} disabled={participants === 0} data-export-skip
      title={participants === 0 ? 'No sessions pass the current filters'
        : `One row per participant × module (${participants} × 5 = ${participants * 5} rows), for matching to surveys by participant ID`}>
      {saved ? <SavedIcon /> : <Icon icon={FileSpreadsheet} />}{saved ? 'Saved' : 'Analysis export'}
    </button>
  );
}

const shortSha = (sha: string): string => `${sha.slice(0, 12)}…`;

export function FreezeDataset() {
  const a = useAnalysis();
  const data = useData();
  const meta = useExportMeta();
  const frozen = useFrozen();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [plan, setPlan] = useState<FreezePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // Signed out, or the dashboard/ rules aren't published (read denied): nothing to show.
  if (frozen.status === 'off' || frozen.readDenied) return null;

  const offline = frozen.mode === 'firebase' && data.live?.connection !== 'online';
  const blocker = frozen.status === 'loading' ? 'Loading frozen datasets…'
    : frozen.status === 'error' ? frozen.error ?? 'Frozen datasets could not be loaded.'
      : offline ? 'Offline: a dataset can be frozen once the connection is back.' : null;

  const open = async () => {
    setError(null);
    setDone(null);
    setPlan(null);
    dialog.current?.showModal();
    try {
      const sessions = a.allSessions.filter((s) => a.study(s.runId).included);
      setPlan(await buildFreezeInput({ sessions, raw: rawOf(a.dataset), snapshotMs: meta.datasetMs, dashboardVersion: APP_VERSION, rulesVersion: RULES_VERSION }));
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
      setDone(await frozen.freeze(plan));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const download = (f: Frozen) => saveBlob(frozenFileName(f.id), csvBlob(f.analysisCsv));

  return (
    <span className={dl.menu} data-export-skip>
      <button type="button" className={dl.exportAll} onClick={() => void open()}
        title="Save the analysis export of all study sessions with the versions and a hash of the raw data, to reproduce the numbers later">
        <Icon icon={Snowflake} />Freeze dataset{frozen.list.length ? <span className={ui.meta}> · {frozen.list.length} frozen</span> : null}
      </button>
      <dialog ref={dialog} className={flagStyles.dialog} aria-labelledby={titleId} onCancel={(e) => { if (busy) e.preventDefault(); }}
        style={{ width: 'min(640px, calc(100vw - 32px))' }}>
        <h2 id={titleId}>Freeze dataset</h2>
        <p className={ui.note}>
          Saves the analysis export of <strong>every study session</strong> (no other filters, dev trials left out) so the same
          numbers can be downloaded again later, unchanged.
        </p>
        {plan ? (
          <div className={flagStyles.writes}>
            {frozen.mode === 'fixture' ? (
              <>Fixture data: the frozen dataset is kept in this tab only. Nothing is written anywhere.<br /></>
            ) : (
              <>Writes one new record <code>dashboard/frozen/&lt;date&gt;_&lt;id&gt;</code> (write-once; nothing else changes, nothing is deleted):<br /></>
            )}
            <code>by</code> {frozen.email ?? '(your email)'}<br />
            <code>dashboardVersion</code> {plan.dashboardVersion}<br />
            <code>rulesVersion</code> {plan.rulesVersion} (DATA_RULES.md)<br />
            <code>rawSha256</code> <span title={plan.rawSha256}>{shortSha(plan.rawSha256)}</span> (the raw snapshot, keys sorted)<br />
            <code>analysisCsv</code> {plan.participants} participants × 5 = {plan.rows} rows ({plan.analysisCsv.length.toLocaleString()} characters)
          </div>
        ) : !error ? <p className={ui.meta}>Preparing…</p> : null}
        {done ? <p role="status">Frozen as <span className={ui.mono}>{done}</span>.</p> : null}
        {error ? <p className={flagStyles.error} role="alert">{error}</p> : null}
        {blocker && !error ? <p className={ui.meta} role="status">{blocker}</p> : null}
        <div className={flagStyles.actions}>
          <button type="button" className={flagStyles.secondary} onClick={close} disabled={busy}>Close</button>
          <button type="button" className={flagStyles.primary} onClick={() => void save()} disabled={busy || !plan || blocker !== null || done !== null}>
            {busy ? 'Freezing…' : 'Freeze now'}
          </button>
        </div>

        <h2 style={{ marginTop: 20 }}>Frozen datasets</h2>
        {frozen.list.length ? (
          <div style={{ overflowX: 'auto' }}>
          <table className={ui.table} style={{ width: '100%', fontSize: 12, whiteSpace: 'nowrap' }}>
            <thead><tr><th>Frozen</th><th>By</th><th>Dashboard</th><th>Rules</th><th>Raw SHA-256</th><th /></tr></thead>
            <tbody>
              {frozen.list.map((f) => (
                <tr key={f.id}>
                  <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(f.atMs)}</td>
                  <td>{f.by}</td>
                  <td>{f.dashboardVersion}</td>
                  <td>{f.rulesVersion}</td>
                  <td className={ui.mono} title={f.rawSha256}>{shortSha(f.rawSha256)}</td>
                  <td><button type="button" className={flagStyles.secondary} onClick={() => download(f)} title={frozenFileName(f.id)}>CSV</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : <p className={ui.meta}>None yet.</p>}
      </dialog>
    </span>
  );
}
