import type { ReactNode } from 'react';
import { useAuth } from './AuthContext.ts';
import { readerKey, type AuthUser } from './authState.ts';
import styles from './auth.module.css';

function AuthScreen({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <main className={styles.screen}>
      <section className={styles.card} aria-live="polite">
        <p className={styles.brand}>ViRLE Dashboard</p>
        {title && <h1 className={styles.title}>{title}</h1>}
        {children}
      </section>
    </main>
  );
}

export function CheckingScreen() {
  return (
    <AuthScreen>
      <p className={styles.muted}>Checking sign-in…</p>
    </AuthScreen>
  );
}

export function SignInScreen() {
  const auth = useAuth();
  const pending = auth.status === 'signed-out' && auth.pending;
  const error = auth.status === 'signed-out' ? auth.error : undefined;
  return (
    <AuthScreen title="Sign in">
      <p>Team-only view of the ViRLE study sessions. Sign in with a Google account that is on the reader list.</p>
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={() => void auth.signIn()} disabled={pending}>
          {pending ? 'Waiting for Google…' : 'Sign in with Google'}
        </button>
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </AuthScreen>
  );
}

/** Shown when the database rules refuse the read (PERMISSION_DENIED) for a signed-in user. */
export function NotOnListScreen({ user }: { user: AuthUser }) {
  const auth = useAuth();
  const email = user.email ?? '(no email)';
  return (
    <AuthScreen title="No access">
      <p>
        <strong>{email}</strong> is not on the reader list — ask Nathan to add it.
      </p>
      {!user.emailVerified && <p>This account's email address is not verified; only verified emails can read the data.</p>}
      {user.email && (
        <p className={styles.muted}>
          Reader entry to add in the Realtime Database: <code className={styles.code}>dashboardReaders/{readerKey(user.email)}</code> ={' '}
          <code className={styles.code}>true</code>
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={() => window.location.reload()}>Try again</button>
        <button type="button" onClick={() => void auth.signOut()}>Use another account</button>
      </div>
    </AuthScreen>
  );
}
