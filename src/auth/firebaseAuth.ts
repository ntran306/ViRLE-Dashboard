// Thin wrapper over Firebase Auth: Google sign-in with a pop-up. Loaded lazily (never in fixture mode).
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type Auth, type User } from 'firebase/auth';
import type { AuthUser } from './authState.ts';

export interface AuthClient {
  /** Calls back with the current user (or null) now and on every change; returns an unsubscribe function. */
  watch(onUser: (user: AuthUser | null) => void): () => void;
  /** Opens the Google pop-up. Rejects with a Firebase Auth error (`code` 'auth/…') on failure. */
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

export function toAuthUser(user: User): AuthUser {
  return { uid: user.uid, email: user.email, emailVerified: user.emailVerified };
}

export function createAuthClient(auth: Auth): AuthClient {
  const provider = new GoogleAuthProvider();
  // Always show the account chooser, so someone on the wrong account can pick another after signing out.
  provider.setCustomParameters({ prompt: 'select_account' });
  return {
    watch: (onUser) => onAuthStateChanged(auth, (user) => onUser(user ? toAuthUser(user) : null)),
    signIn: async () => {
      await signInWithPopup(auth, provider);
    },
    signOut: () => signOut(auth),
  };
}
