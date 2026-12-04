import { useAuth } from '../auth/AuthContext.ts';
import styles from './AuthStatus.module.css';

/** Signed-in email + Sign out, for the top bar. Renders nothing when not signed in (or in fixture mode). */
export function AuthStatus() {
  const auth = useAuth();
  if (auth.status !== 'signed-in') return null;
  const email = auth.user.email ?? 'Signed in';
  return (
    <span className={styles.wrap}>
      <span className={styles.email} title={email}>{email}</span>
      <button type="button" className={styles.button} onClick={() => void auth.signOut()}>Sign out</button>
    </span>
  );
}
