import { createContext, useContext } from 'react';
import type { AuthState } from './authState.ts';

export type { AuthState, AuthUser } from './authState.ts';

export type AuthContextValue = AuthState & {
  /** Opens the Google sign-in pop-up. Errors end up in `error` of the signed-out state. */
  signIn(): Promise<void>;
  signOut(): Promise<void>;
};

const noop = async () => {};

export const AuthContext = createContext<AuthContextValue>({ status: 'checking', signIn: noop, signOut: noop });

/** Sign-in state (`status`: disabled | checking | signed-out | signed-in) plus signIn / signOut. */
export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
