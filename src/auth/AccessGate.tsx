import type { ReactNode } from 'react';
import { FORCED_VIEWER } from '../data/index.ts';
import { useData } from '../data/useData.ts';
import { roleFor, type DataPhase } from '../viewer/role.ts';
import { useViewerEntry } from '../viewer/useViewerEntry.ts';
import { ViewerApp } from '../viewer/ViewerApp.tsx';
import { useAuth } from './AuthContext.ts';
import { CheckingScreen, NotOnListScreen, SignInScreen } from './screens.tsx';

/**
 * Renders the app only when the data may be shown, by role (src/viewer/role.ts):
 *
 * | role        | renders                                                                 |
 * |-------------|-------------------------------------------------------------------------|
 * | checking    | CheckingScreen                                                          |
 * | signed-out  | SignInScreen                                                            |
 * | reader      | children (the full app; data errors and loading are left to the pages) |
 * | viewer      | ViewerApp: the published summary only (D5), never the sessions          |
 * | not-on-list | NotOnListScreen                                                         |
 *
 * A viewer gets no read on virle/ from the database rules; the viewer app never mounts the reader providers (flags,
 * status, notes), so it doesn't even ask for them.
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const data = useData();
  const viewer = useViewerEntry();
  const phase: DataPhase = data.phase === 'ready' ? 'ready'
    : data.phase === 'error' ? (data.kind === 'permission-denied' ? 'denied' : 'error') : 'loading';
  const role = roleFor(auth.status, FORCED_VIEWER, phase, viewer);
  if (role === 'checking') return <CheckingScreen />;
  if (role === 'signed-out') return <SignInScreen />;
  if (role === 'viewer') return <ViewerApp />;
  if (role === 'not-on-list' && auth.status === 'signed-in') return <NotOnListScreen user={auth.user} />;
  return children;
}
