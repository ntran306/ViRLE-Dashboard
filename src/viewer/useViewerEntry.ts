// D5: the signed-in user's own dashboardViewers/ entry, live. 'pending' until the first answer; a refused read (the
// viewer rules not published yet) counts as false, so it never holds a reader up. Fixtures: false (dev:viewer forces
// the viewer app in role.ts instead).
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext.ts';
import { USE_FIXTURES } from '../data/index.ts';
import type { ViewerEntry } from './role.ts';

export function useViewerEntry(): ViewerEntry {
  const auth = useAuth();
  const uid = auth.status === 'signed-in' ? auth.user.uid : null;
  const email = auth.status === 'signed-in' ? auth.user.email : null;
  const [entry, setEntry] = useState<{ uid: string; viewer: boolean } | null>(null);

  useEffect(() => {
    if (USE_FIXTURES || !uid || !email) return;
    let cancelled = false;
    let off: (() => void) | undefined;
    const set = (viewer: boolean) => { if (!cancelled) setEntry({ uid, viewer }); };
    Promise.all([import('../data/firebase.ts'), import('../data/viewerRole.ts')]).then(
      ([{ getFirebase }, { subscribeViewerEntry }]) => {
        if (!cancelled) off = subscribeViewerEntry(getFirebase().db, email, set, () => set(false));
      },
      () => set(false),
    );
    return () => { cancelled = true; off?.(); };
  }, [uid, email]);

  if (USE_FIXTURES || !uid || !email) return false;
  return entry?.uid === uid ? entry.viewer : 'pending';
}
