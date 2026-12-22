import { useAuth } from '../auth/AuthContext.ts';
import styles from './AuthStatus.module.css';

/** Signed-in email + Sign out, for the top bar. Renders nothing when not signed in (or in fixture mode).
 *  `compact` (a bar with page tabs): below 1500 px the email is only the button's tooltip. */
export function AuthStatus({ compact = false }: { compact?: boolean }) {
  const auth = useAuth();
  if (auth.status !== 'signed-in') return null;
  const email = auth.user.email ?? 'Signed in';
  return (
    <span className={compact ? `${styles.wrap} ${styles.compact}` : styles.wrap}>
      <span className={styles.email} title={email}>{email}</span>
      <button type="button" className={styles.button} title={`Signed in as ${email}`} onClick={() => void auth.signOut()}>Sign out</button>
    </span>
  );
}
