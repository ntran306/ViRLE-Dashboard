// Session page: the run's schemaVersion 3 event log (virleEvents/<runId>), read once when the strip is opened
// (src/data/events.ts), never through the live virle/ listener. Shows the C2 gap check against the run row's
// eventCount and the events as a table (with the table's own CSV download).
import { useCallback, useState } from 'react';
import { DataTable } from '../components/DataTable.tsx';
import ui from '../components/ui.module.css';
import { loadRunEvents } from '../data/events.ts';
import { tutorEvents } from '../data/tutorEvents.ts';
import { useOnDemand } from '../data/useOnDemand.ts';
import { etDateTime } from '../model/sceneTimeline.ts';
import { eventGaps, parseEvents, seqRanges, type EventRec } from '../model/events.ts';
import type { Session } from '../model/index.ts';

const json = (v: unknown): string => JSON.stringify(v);

export function EventLog({ session }: { session: Session }) {
  const [open, setOpen] = useState(false);
  const load = useCallback((runId: string) => loadRunEvents(runId).then((raw) => {
    const events = parseEvents(raw);
    // Tutor events on a run without the assistant flag show up in the data checks.
    tutorEvents.seen(runId, events);
    return events;
  }), []);
  const res = useOnDemand(session.runId, open, load);
  // Older runs (schemaVersion < 3) never wrote events.
  if (session.schemaVersion === undefined || session.schemaVersion < 3) return null;
  return (
    <details className={ui.strip} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><span className={ui.stripTitle}>Event log</span> <span className={ui.meta}>{session.eventCount !== undefined ? `${session.eventCount} events reported` : 'loaded on demand'}</span></summary>
      <div className={ui.stripBody}>
        {res.state === 'loading' || res.state === 'idle' ? <p className={ui.note}>Loading events…</p> : null}
        {res.state === 'error' ? <p className={`${ui.notice} ${ui.error}`} role="alert">Could not load the events: {res.error}</p> : null}
        {res.state === 'ready' ? <EventTable session={session} events={res.value} /> : null}
      </div>
    </details>
  );
}

function EventTable({ session, events }: { session: Session; events: EventRec[] }) {
  const gaps = eventGaps(events, session.eventCount);
  return (
    <>
      <p className={ui.note}>
        {gaps.have} of {gaps.expected} events arrived
        {gaps.missing.length ? <> · <strong>missing seq {seqRanges(gaps.missing.slice(0, 200))}{gaps.missing.length > 200 ? ' …' : ''}</strong> (still queued on the headset, or lost)</> : ' · no gaps'}
      </p>
      <DataTable<EventRec>
        rows={events} rowKey={(r) => String(r.seq)} maxHeight={480}
        download={{ id: `events-${session.runId}`, title: `Event log ${session.runId}` }}
        empty="No events for this run (none sent yet, or still queued on the headset)."
        columns={[
          { key: 'seq', label: 'Seq', value: (r) => r.seq, num: true },
          { key: 'time', label: 'Headset time (ET)', value: (r) => r.headsetMs ?? null, render: (r) => (r.headsetMs !== undefined ? etDateTime(r.headsetMs) : '–') },
          { key: 'event', label: 'Event', value: (r) => r.event },
          { key: 'scene', label: 'Scene', value: (r) => r.scene ?? '' },
          { key: 'data', label: 'Data', value: (r) => (Object.keys(r.data).length ? json(r.data) : '') },
        ]}
      />
    </>
  );
}
