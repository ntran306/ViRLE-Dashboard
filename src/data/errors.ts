// Classifies errors from a data source so the UI can pick the right screen.

/**
 * - `permission-denied`: the database rules refused the read (signed-in email not in dashboardReaders/, or
 *   email not verified). The app shows the "not on the reader list" screen.
 * - `too-big`: RTDB refused to send virle/ in one request (PLAN.md §6.3, milestone M6).
 * - `network`: the request could not reach the server.
 * - `unknown`: anything else (e.g. a missing fixture file).
 */
export type DataErrorKind = 'permission-denied' | 'too-big' | 'network' | 'unknown';

/**
 * RTDB listener errors carry `code` = 'PERMISSION_DENIED' | 'TOO_BIG' | 'UNAVAILABLE' and a message like
 * 'permission_denied at /virle: Client doesn't have permission…'.
 */
export function errorKind(err: unknown): DataErrorKind {
  const code = err !== null && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code.toLowerCase() : '';
  const message = err instanceof Error ? err.message.toLowerCase() : '';
  const is = (rtdbCode: string) => code === rtdbCode || message.startsWith(`${rtdbCode} `);
  if (is('permission_denied')) return 'permission-denied';
  if (is('too_big')) return 'too-big';
  if (is('unavailable') || code === 'auth/network-request-failed' || /network error|failed to fetch/.test(message)) return 'network';
  return 'unknown';
}

export function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}
