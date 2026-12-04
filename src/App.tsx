import { createBrowserRouter, Navigate } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { DataProvider } from './data/DataProvider.tsx';
import { SessionsPage } from './pages/SessionsPage.tsx';

// M0: only the Sessions list. Overview (/), session detail, modules, questions, export and health arrive in M3/M5.
const router = createBrowserRouter([
  { path: '/', element: <Navigate to="/sessions" replace /> },
  { path: '/sessions', element: <SessionsPage /> },
  { path: '*', element: <Navigate to="/sessions" replace /> },
]);

export default function App() {
  return (
    <DataProvider>
      <RouterProvider router={router} />
    </DataProvider>
  );
}
