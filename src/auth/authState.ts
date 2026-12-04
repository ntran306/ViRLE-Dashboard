// Sign-in state and the pure reducer AuthProvider drives it with. No Firebase imports here.

export interface AuthUser {
  uid: string;
  email: string | null;
  /** The rules only allow verified emails; Google accounts are always verified. */
  emailVerified: boolean;
}

export type AuthState =
  /** VITE_DATA_SOURCE=fixture: no sign-in at all. */
  | { status: 'disabled' }
  /** Firebase is loading and restoring a saved session. */
  | { status: 'checking' }
  /** `pending` while the Google pop-up is open; `error` is a message for the sign-in screen. */
  | { status: 'signed-out'; pending: boolean; error?: string }
  | { status: 'signed-in'; user: AuthUser };

export type AuthAction =
  /** From onAuthStateChanged. */
  | { type: 'user'; user: AuthUser | null }
  | { type: 'sign-in-start' }
  | { type: 'sign-in-failed'; code: string }
  /** The Firebase SDK could not be loaded or initialised. */
  | { type: 'unavailable'; message: string };

/**
 * | from                 | action          | to                                                   |
 * |----------------------|-----------------|------------------------------------------------------|
 * | disabled             | any             | disabled                                             |
 * | any other            | user(u)         | signed-in(u)                                         |
 * | any other            | user(null)      | signed-out (keeps a sign-in error, pending=false)    |
 * | signed-out           | sign-in-start   | signed-out pending=true, error cleared               |
 * | signed-out           | sign-in-failed  | signed-out pending=false, error=describeAuthError    |
 * | checking/signed-out  | unavailable     | signed-out pending=false, error=message              |
 * | otherwise            | any             | unchanged                                            |
 */
export function authReducer(state: AuthState, action: AuthAction): AuthState {
  if (state.status === 'disabled') return state;
  switch (action.type) {
    case 'user':
      if (action.user) return { status: 'signed-in', user: action.user };
      return { status: 'signed-out', pending: false, ...(state.status === 'signed-out' && state.error ? { error: state.error } : {}) };
    case 'sign-in-start':
      return state.status === 'signed-out' ? { status: 'signed-out', pending: true } : state;
    case 'sign-in-failed': {
      if (state.status !== 'signed-out') return state;
      const error = describeAuthError(action.code);
      return error ? { status: 'signed-out', pending: false, error } : { status: 'signed-out', pending: false };
    }
    case 'unavailable':
      return state.status === 'signed-in' ? state : { status: 'signed-out', pending: false, error: action.message };
  }
}

/** Firebase Auth errors carry `code` like 'auth/popup-blocked'. */
export function authErrorCode(err: unknown): string {
  return err !== null && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : 'unknown';
}

/** Message for the sign-in screen, or undefined when the user simply closed the pop-up. */
export function describeAuthError(code: string): string | undefined {
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return undefined;
    case 'auth/popup-blocked':
      return 'The browser blocked the Google sign-in pop-up. Allow pop-ups for this site and try again.';
    case 'auth/unauthorized-domain':
      return "This site's address is not an authorized domain for sign-in. Add it in Firebase console → Authentication → Settings → Authorized domains.";
    case 'auth/operation-not-allowed':
      return 'Google sign-in is not enabled for this Firebase project (Authentication → Sign-in method).';
    case 'auth/network-request-failed':
      return 'Network error while signing in. Check the connection and try again.';
    default:
      return `Sign-in failed (${code}).`;
  }
}

/** The `dashboardReaders/` key for an email, as the rules compute it: lower-cased, every "." → ",". */
export function readerKey(email: string): string {
  return email.toLowerCase().replaceAll('.', ',');
}
