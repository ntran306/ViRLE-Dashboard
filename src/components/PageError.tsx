// Shown in place of a page that failed. A page file missing after a deploy reloads the dashboard once, on the same
// address; anything else (or a second failure within a minute) shows what happened and a Reload button.
import { useEffect, useState } from 'react';
import { useRouteError } from 'react-router';
import { isMissingChunk, shouldReload } from '../lib/staleChunk.ts';
import ui from './ui.module.css';

const KEY = 'virle.pageReloadAtMs';

/** Whether to reload by itself. No when the reload couldn't be remembered (storage blocked): it could loop. */
function decide(error: unknown): boolean {
  try {
    const last = sessionStorage.getItem(KEY);
    sessionStorage.setItem(KEY, last ?? '0');
    return shouldReload(error, Date.now(), Number(last) || null, navigator.onLine);
  } catch { return false; }
}

export function PageError() {
  const error = useRouteError();
  const [reloading] = useState(() => decide(error));
  useEffect(() => {
    if (!reloading) return;
    sessionStorage.setItem(KEY, String(Date.now()));
    window.location.reload();
  }, [reloading]);

  if (reloading) return <main className={ui.page}><p className={ui.meta} role="status">Loading the latest version of the dashboard…</p></main>;
  const missing = isMissingChunk(error);
  return (
    <main className={ui.page}>
      <div className={ui.pageHead}><h1>{missing ? 'This page couldn’t be loaded' : 'Something went wrong on this page'}</h1></div>
      <div className={ui.notice} role="alert">
        <p style={{ marginTop: 0 }}>
          {missing
            ? 'The dashboard was updated or the connection dropped. Check your internet connection, wait a minute, then reload.'
            : 'No data was changed. Reload the page; if it happens again, send the text below to the team.'}
        </p>
        <button type="button" onClick={() => window.location.reload()}>Reload</button>
        <p className={ui.mono} style={{ marginBottom: 0, overflowWrap: 'anywhere' }}>{error instanceof Error ? error.message : String(error)}</p>
      </div>
    </main>
  );
}
