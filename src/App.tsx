import { createBrowserRouter, Navigate } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Layout } from './components/Layout.tsx';
import { DataProvider } from './data/DataProvider.tsx';
import { PageError } from './components/PageError.tsx';
import { KeepFiltersRedirect } from './components/KeepFiltersRedirect.tsx';
import { FlagsProvider } from './flags/FlagsProvider.tsx';
import { LabelsProvider } from './labels/LabelsProvider.tsx';
import { StatusProvider } from './status/StatusProvider.tsx';
import { LivePage } from './pages/LivePage.tsx';
import { NotesProvider } from './notes/NotesProvider.tsx';
import { ModulePage } from './pages/ModulePage.tsx';
import { OverviewPage } from './pages/OverviewPage.tsx';
import { ParticipantPage } from './pages/ParticipantPage.tsx';
import { QuestionsPage } from './pages/QuestionsPage.tsx';
import { SessionDetailPage } from './pages/SessionDetailPage.tsx';
import { SessionsPage } from './pages/SessionsPage.tsx';
import { SurveysProvider } from './surveys/SurveysProvider.tsx';

// Pages with their own file, loaded on first visit and, below, in the background once the dashboard is up: a tab left
// open over a deploy then already has them (the old files are gone from the site by then).
const PAGES = {
  physiology: () => import('./pages/PhysiologyPage.tsx').then((m) => ({ Component: m.PhysiologyPage })),
  tutor: () => import('./pages/TutorPage.tsx').then((m) => ({ Component: m.TutorPage })),
  pair: () => import('./pages/PairPage.tsx').then((m) => ({ Component: m.PairPage })),
  surveys: () => import('./pages/SurveysPage.tsx').then((m) => ({ Component: m.SurveysPage })),
  settings: () => import('./pages/SettingsPage.tsx').then((m) => ({ Component: m.SettingsPage })),
};
const PRELOAD_AFTER_MS = 4_000;
// A failure here is silent: opening the page tries again, and PageError handles that one.
window.setTimeout(() => { for (const load of [...Object.values(PAGES), () => import('fflate')]) load().catch(() => undefined); }, PRELOAD_AFTER_MS);

// Routes of PLAN.md §5. basename = Vite's base: '/' locally, '/ViRLE-Dashboard/' on GitHub Pages (vite.config.ts),
// so routes and links stay root-relative.
const router = createBrowserRouter(
  [
    {
      element: <Layout />,
      errorElement: <PageError />,
      // Without its own path: a page's error shows below the top bar, so the other pages stay one click away.
      children: [{ errorElement: <PageError />, children: [
        { path: '/', element: <OverviewPage /> },
        { path: '/sessions', element: <SessionsPage /> },
        { path: '/sessions/:runId', element: <SessionDetailPage /> },
        // B8: every session of one person (participant index + participantId), linked from the session page.
        { path: '/participants/:participantId', element: <ParticipantPage /> },
        { path: '/modules', element: <Navigate to="/modules/M0" replace /> },
        { path: '/modules/:moduleId', element: <ModulePage /> },
        { path: '/questions', element: <QuestionsPage /> },
        { path: '/live', element: <LivePage /> },
        { path: '/physiology', lazy: PAGES.physiology },
        // AI tutor (PLAN §16): Insights and Pair headsets, one tab. The lab laptop's launcher opens /tutor/pair.
        { path: '/tutor', lazy: PAGES.tutor },
        { path: '/tutor/pair', lazy: PAGES.pair },
        // Surveys (D4): its own chunk, so the CSV parser loads only there. Linked from the top-bar icon, not a tab.
        { path: '/surveys', lazy: PAGES.surveys },
        // Settings (PLAN §14): custom labels for now; linked from the top-bar gear icon, not a tab. Its own chunk.
        { path: '/settings', lazy: PAGES.settings },
        // Retired pages: Health is the Overview's "Data checks" strip, Export a menu on Sessions and Modules.
        { path: '/health', element: <KeepFiltersRedirect to="/" extra={{ checks: '1' }} /> },
        { path: '/export', element: <KeepFiltersRedirect to="/sessions" extra={{ export: '1' }} /> },
        { path: '*', element: <Navigate to="/" replace /> },
      ] }],
    },
  ],
  { basename: import.meta.env.BASE_URL },
);

export default function App() {
  return (
    <DataProvider>
      <FlagsProvider>
        <StatusProvider>
          <NotesProvider>
            <SurveysProvider>
              <LabelsProvider>
                <RouterProvider router={router} />
              </LabelsProvider>
            </SurveysProvider>
          </NotesProvider>
        </StatusProvider>
      </FlagsProvider>
    </DataProvider>
  );
}
