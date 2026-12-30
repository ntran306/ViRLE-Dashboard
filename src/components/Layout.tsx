// App frame: top bar (brand, tabs, live indicator, theme, account), the global filter row (§4.3), then the page.
// Pages render only once data is ready; they read it through useAnalysis(). Pair headsets needs no data and never waits.
import {
  Activity, CircleQuestionMark, ClipboardList, Layers, LayoutDashboard, Monitor, Moon, Radio, RectangleGoggles, Settings, Sparkles, Sun, type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigationType } from 'react-router';
import { useData } from '../data/useData.ts';
import { useFlags } from '../flags/FlagsContext.ts';
import { useLabels } from '../labels/LabelsContext.ts';
import { pickerLabels } from '../model/labels.ts';
import { drawKey, routeSection } from '../lib/motionTiming.ts';
import { firstEntrance, nextEntrance } from '../lib/pageEntrance.ts';
import { useStatusOverrides } from '../status/StatusContext.ts';
import { getAnalysis } from '../state/analysis.ts';
import { AnalysisContext } from '../state/AnalysisContext.ts';
import { EntranceContext } from '../state/EntranceContext.ts';
import { useTheme } from '../state/theme.ts';
import { linkTo, useFilters } from '../state/url.ts';
import { APP_VERSION } from '../version.ts';
import { AuthStatus } from './AuthStatus.tsx';
import { FilterBar } from './FilterBar.tsx';
import { Icon } from './Icon.tsx';
import { LiveIndicator } from './LiveIndicator.tsx';
import { NavTabs } from './NavTabs.tsx';
import styles from './Layout.module.css';
import ui from './ui.module.css';

const TABS: { to: string; label: string; icon: LucideIcon; match: (p: string) => boolean }[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, match: (p) => p === '/' },
  { to: '/sessions', label: 'Sessions', icon: RectangleGoggles, match: (p) => p.startsWith('/sessions') },
  { to: '/modules/M0', label: 'Modules', icon: Layers, match: (p) => p.startsWith('/modules') },
  { to: '/questions', label: 'Questions', icon: CircleQuestionMark, match: (p) => p.startsWith('/questions') },
  { to: '/live', label: 'Live', icon: Radio, match: (p) => p.startsWith('/live') },
  { to: '/physiology', label: 'Physiology', icon: Activity, match: (p) => p === '/physiology' },
  { to: '/tutor', label: 'Tutor', icon: Sparkles, match: (p) => p.startsWith('/tutor') },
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
  // A view already seen comes back at once, with a shorter fade and no row or chart entrance (lib/pageEntrance.ts).
  const view = drawKey(pathname, search);
  const [entered, setEntered] = useState(() => firstEntrance(section, view));
  const entrance = nextEntrance(entered, section, view, navigated);
  if (entrance !== entered) setEntered(entrance);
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
          <NavTabs tabs={TABS.map((t) => ({ label: t.label, icon: t.icon, to: linkTo(search, t.to), active: t.match(pathname) }))} />
          <div className={styles.right}>
            <LiveIndicator />
            <Link to={linkTo(search, '/surveys')} className={`${styles.iconButton} ${styles.iconLink}`} title="Surveys" aria-label="Surveys" aria-current={pathname.startsWith('/surveys') ? 'page' : undefined}>
              <Icon icon={ClipboardList} /><span>Surveys</span>
            </Link>
            <Link to={linkTo(search, '/settings')} className={`${styles.iconButton} ${styles.iconLink}`} title="Settings" aria-label="Settings" aria-current={pathname.startsWith('/settings') ? 'page' : undefined}>
              <Icon icon={Settings} /><span>Settings</span>
            </Link>
            <button type="button" className={styles.iconButton} onClick={cycleTheme} title={THEME_LABEL[theme]} aria-label={THEME_LABEL[theme]}>
              <Icon icon={THEME_ICON[theme]} />
            </button>
            <AuthStatus compact />
          </div>
        </div>
        {standalone ? (
          // Same height as the filter row, so the Tutor switcher stays put between its two pages.
          <p className={`${styles.filters} ${styles.noFilters}`}>Filters don't apply to this page.</p>
        ) : (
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
          <EntranceContext.Provider value={entrance.speed}>
            <div key={section} className={entrance.fade === 'none' ? undefined : `route-${entrance.fade}`}>
              <Outlet />
            </div>
          </EntranceContext.Provider>
        </AnalysisContext.Provider>
      )}
      <footer className={styles.footer}>ViRLE Dashboard {APP_VERSION}</footer>
    </div>
  );
}
