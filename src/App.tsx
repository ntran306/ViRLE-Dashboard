import { createBrowserRouter, Navigate } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { DataProvider } from './data/DataProvider.tsx';
import { SessionsPage } from './pages/SessionsPage.tsx';

// M0: only the Sessions list. Overview (/), session detail, modules, questions, export and health arrive in M3/M5.
// basename = Vite's base: '/' locally, '/ViRLE-Dashboard/' on GitHub Pages (vite.config.ts), so routes stay root-relative.
const router = createBrowserRouter(
  [
    { path: '/', element: <Navigate to="/sessions" replace /> },
    { path: '/sessions', element: <SessionsPage /> },
    { path: '*', element: <Navigate to="/sessions" replace /> },
  ],
  { basename: import.meta.env.BASE_URL },
);

export default function App() {
  return (
    <DataProvider>
      <RouterProvider router={router} />
    </DataProvider>
  );
}
