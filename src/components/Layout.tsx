// App frame: top bar (brand, tabs, live indicator, theme, account), the global filter row (§4.3), then the page.
// Pages render only once data is ready; they read it through useAnalysis(). Pair headsets needs no data and never waits.
import { ClipboardList, Monitor, Moon, Settings, Sun } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigationType } from 'react-router';
import { useData } from '../data/useData.ts';
import { useFlags } from '../flags/FlagsContext.ts';
import { useLabels } from '../labels/LabelsContext.ts';
import { pickerLabels } from '../model/labels.ts';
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
  { to: '/tutor', label: 'Tutor', match: (p) => p.startsWith('/tutor') },
];
/** Pages that show no study data: no filter row, and they don't wait for the data to load. */
const withoutData = (p: string): boolean => /^\/tutor\/pair\/?$/.test(p);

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
  const standalone = withoutData(pathname);
  const [entered, setEntered] = useState({ section, fade: false });
  if (entered.section !== section) setEntered({ section, fade: navigated });
  const [filters] = useFilters();
  const [theme, cycleTheme] = useTheme();
  const { flags } = useFlags();
  const { overrides } = useStatusOverrides();
  const lab = useLabels();
  // Custom labels filter the view only once they can be read; otherwise ?labels= is ignored (never an empty page).
  const labels = lab.visible ? lab.data : undefined;
  const dataset = data.phase === 'ready' ? data.dataset : null;
  const analysis = useMemo(() => (dataset ? getAnalysis(dataset, filters, undefined, flags, overrides, labels) : null), [dataset, filters, flags, overrides, labels]);
  // Filters menu, Labels: live labels, archived ones only when a session in view has them or they are picked.
  const labelChoices = useMemo(() => (labels && analysis ? {
    options: pickerLabels(labels, analysis.sessions.map((s) => s.runId), [...(filters.labels ?? []), ...(filters.nolabels ?? [])]), defs: labels.defs,
  } : undefined), [labels, analysis, filters.labels, filters.nolabels]);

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
            {lab.visible ? <Link to={linkTo(search, '/settings')} className={styles.iconButton} title="Settings" aria-label="Settings" aria-current={pathname.startsWith('/settings') ? 'page' : undefined}>
              <Icon icon={Settings} />
            </Link> : null}
            <button type="button" className={styles.iconButton} onClick={cycleTheme} title={THEME_LABEL[theme]} aria-label={THEME_LABEL[theme]}>
              <Icon icon={THEME_ICON[theme]} />
            </button>
            <AuthStatus />
          </div>
        </div>
        {standalone ? null : (
          <FilterBar
            counts={analysis ? { matched: analysis.sessions.length, pool: analysis.poolCount, study: analysis.studyCount, dev: analysis.devCount } : null}
            facets={analysis?.facetChoices()}
            labels={labelChoices}
          />
        )}
      </header>

      {!standalone && data.phase === 'loading' ? (
        <main className={ui.page}><p className={ui.meta}>Loading{data.source ? ` ${data.source}` : ''}…</p></main>
      ) : !standalone && data.phase === 'error' ? (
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
