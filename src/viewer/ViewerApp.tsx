// The viewer app (D5): one page, the published aggregate summary. No Sessions, Modules, Questions, Live, session
// pages, raw data, analysis export or freeze; every other URL redirects to it, query string dropped. The database
// rules are what keep viewers out of the data (no read on virle/); this app simply has nothing else to show.
import { Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { createBrowserRouter, Link, Navigate, Outlet, useLocation } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AuthStatus } from '../components/AuthStatus.tsx';
import { Icon } from '../components/Icon.tsx';
import styles from '../components/Layout.module.css';
import { useTheme } from '../state/theme.ts';
import { APP_VERSION } from '../version.ts';
import { ViewerOverview } from './ViewerOverview.tsx';
import v from './viewer.module.css';

const THEME_LABEL = { system: 'Theme: system', light: 'Theme: light', dark: 'Theme: dark' } as const;
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon } as const;

function ViewerLayout() {
  const [theme, cycleTheme] = useTheme();
  return (
    <div className={styles.app}>
      <header className={styles.top}>
        <div className={styles.bar}>
          <Link to="/" className={styles.brand}>ViRLE <span>Dashboard</span></Link>
          <span className={v.badge} title="Viewer account: totals and charts only, no individual sessions">Summary for viewers</span>
          <div className={styles.right}>
            <button type="button" className={styles.iconButton} onClick={cycleTheme} title={THEME_LABEL[theme]} aria-label={THEME_LABEL[theme]}>
              <Icon icon={THEME_ICON[theme]} />
            </button>
            <AuthStatus />
          </div>
        </div>
      </header>
      <Outlet />
      <footer className={styles.footer}>ViRLE Dashboard {APP_VERSION}</footer>
    </div>
  );
}

/** "/" with no query string; anything else goes there. */
function OnlyRoot() {
  const { search, hash } = useLocation();
  return search || hash ? <Navigate to="/" replace /> : <ViewerOverview />;
}

export function ViewerApp() {
  // Created on mount, not at import: the reader app's router stays the only one unless this user is a viewer.
  const [router] = useState(() => createBrowserRouter(
    [{ element: <ViewerLayout />, children: [{ path: '/', element: <OnlyRoot /> }, { path: '*', element: <Navigate to="/" replace /> }] }],
    { basename: import.meta.env.BASE_URL },
  ));
  return <RouterProvider router={router} />;
}
