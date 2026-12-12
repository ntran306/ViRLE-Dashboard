// App frame: top bar (brand, tabs, live indicator, theme, account), the global filter row (§4.3), then the page.
// Pages render only once data is ready; they read it through useAnalysis().
import { ClipboardList, Monitor, Moon, Sun } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigationType } from 'react-router';
import { useData } from '../data/useData.ts';
import { useFlags } from '../flags/FlagsContext.ts';
import { routeSection } from '../lib/motionTiming.ts';
import { useStatusOverrides } from '../status/StatusContext.ts';
import { getAnalysis } from '../state/analysis.ts';
import { AnalysisContext } from '../state/AnalysisContext.ts';
import { useTheme } from '../state/theme.ts';
import { linkTo, useFilters } from '../state/url.ts';
import { APP_VERSION } from '../version.ts';
import { AuthStatus } from './AuthStatus.tsx';
import { FilterBar } from './FilterBar.tsx';
import { Icon } from './Icon.tsx';
import { LiveIndicator } from './LiveIndicator.tsx';
import styles from './Layout.module.css';
import ui from './ui.module.css';

const TABS: { to: string; label: string; match: (p: string) => boolean }[] = [
  { to: '/', label: 'Overview', match: (p) => p === '/' },
  { to: '/sessions', label: 'Sessions', match: (p) => p.startsWith('/sessions') },
  { to: '/modules/M0', label: 'Modules', match: (p) => p.startsWith('/modules') },
  { to: '/questions', label: 'Questions', match: (p) => p.startsWith('/questions') },
  { to: '/live', label: 'Live', match: (p) => p.startsWith('/live') },
];

const THEME_LABEL = { system: 'Theme: system', light: 'Theme: light', dark: 'Theme: dark' } as const;
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon } as const;

export function Layout() {
  const data = useData();
  const { pathname, search } = useLocation();
  // The page fades in only when the section changes (another tab or a session page) by an in-app click: never on the
  // first load, a redirect or Back, and never for another module, other filters or ?checks=1 (those swap their own
  // content, see useSwapIn). Keyed by section, so in-page controls (module switcher, Raw data) are never re-mounted.
  const navigated = useNavigationType() === 'PUSH';
  const section = routeSection(pathname);
  const [entered, setEntered] = useState({ section, fade: false });
  if (entered.section !== section) setEntered({ section, fade: navigated });
  const [filters] = useFilters();
  const [theme, cycleTheme] = useTheme();
  const { flags } = useFlags();
  const { overrides } = useStatusOverrides();
  const dataset = data.phase === 'ready' ? data.dataset : null;
  const analysis = useMemo(() => (dataset ? getAnalysis(dataset, filters, undefined, flags, overrides) : null), [dataset, filters, flags, overrides]);

  return (
    <div className={styles.app}>
      <header className={styles.top}>
        <div className={styles.bar}>
          <Link to={linkTo(search, '/')} className={styles.brand}>ViRLE <span>Dashboard</span></Link>
          <nav aria-label="Pages" className={styles.tabs}>
            {TABS.map((t) => (
              <Link
                key={t.label}
                to={linkTo(search, t.to)}
                className={styles.tab}
                aria-current={t.match(pathname) ? 'page' : undefined}
              >
                {t.label}
              </Link>
            ))}
          </nav>
          <div className={styles.right}>
            <LiveIndicator />
            <Link to={linkTo(search, '/surveys')} className={styles.iconButton} title="Surveys" aria-label="Surveys" aria-current={pathname.startsWith('/surveys') ? 'page' : undefined}>
              <Icon icon={ClipboardList} />
            </Link>
            <button type="button" className={styles.iconButton} onClick={cycleTheme} title={THEME_LABEL[theme]} aria-label={THEME_LABEL[theme]}>
              <Icon icon={THEME_ICON[theme]} />
            </button>
            <AuthStatus />
          </div>
        </div>
        <FilterBar
          counts={analysis ? { matched: analysis.sessions.length, pool: analysis.poolCount, study: analysis.studyCount, dev: analysis.devCount } : null}
          facets={analysis?.facetChoices()}
        />
      </header>

      {data.phase === 'loading' ? (
        <main className={ui.page}><p className={ui.meta}>Loading{data.source ? ` ${data.source}` : ''}…</p></main>
      ) : data.phase === 'error' ? (
        <main className={ui.page}>
          <div className={`${ui.notice} ${ui.error}`} role="alert">
            <strong>Can't load data{data.source ? ` (${data.source})` : ''}.</strong>
            <p>{data.error.message}</p>
          </div>
        </main>
      ) : (
        <AnalysisContext.Provider value={analysis}>
          <div key={section} className={entered.fade ? 'route-enter' : undefined}>
            <Outlet />
          </div>
        </AnalysisContext.Provider>
      )}
      <footer className={styles.footer}>ViRLE Dashboard {APP_VERSION}</footer>
    </div>
  );
}
