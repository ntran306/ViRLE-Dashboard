// Redirect for a retired route that keeps the global filters (and adds `extra` page params), so old deep links work.
import { Navigate, useLocation } from 'react-router';
import { linkTo } from '../state/url.ts';

export function KeepFiltersRedirect({ to, extra }: { to: string; extra?: Record<string, string> }) {
  const { search } = useLocation();
  return <Navigate to={linkTo(search, to, extra)} replace />;
}
