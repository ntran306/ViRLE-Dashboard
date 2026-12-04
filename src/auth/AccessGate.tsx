import type { ReactNode } from 'react';
import { useData } from '../data/useData.ts';
import { useAuth } from './AuthContext.ts';
import { CheckingScreen, NotOnListScreen, SignInScreen } from './screens.tsx';

/**
 * Renders the app only when the data may be shown:
 *
 * | auth status | data                      | renders          |
 * |-------------|---------------------------|------------------|
 * | disabled    | any                       | children         |
 * | checking    | any                       | CheckingScreen   |
 * | signed-out  | any                       | SignInScreen     |
 * | signed-in   | error, permission-denied  | NotOnListScreen  |
 * | signed-in   | anything else             | children         |
 *
 * Other data errors and loading are left to the pages.
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const data = useData();
  if (auth.status === 'checking') return <CheckingScreen />;
  if (auth.status === 'signed-out') return <SignInScreen />;
  if (auth.status === 'signed-in' && data.phase === 'error' && data.kind === 'permission-denied') return <NotOnListScreen user={auth.user} />;
  return children;
}
