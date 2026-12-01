import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AuthUser, LoginResponse } from '@fitflow/shared';
import {
  api,
  clearSession,
  currentRefreshToken,
  loadSession,
  onSessionEnded,
  post,
  saveSession,
} from './api';

type AuthState = { status: 'loading' } | { status: 'out' } | { status: 'in'; user: AuthUser };

interface Auth {
  state: AuthState;
  signedIn: (res: LoginResponse) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    onSessionEnded(() => {
      queryClient.clear();
      setState({ status: 'out' });
    });
    (async () => {
      if (!(await loadSession())) return setState({ status: 'out' });
      try {
        setState({ status: 'in', user: await api<AuthUser>('/auth/me') });
      } catch {
        // Offline or the session ended: the login screen copes with both.
        setState({ status: 'out' });
      }
    })();
  }, [queryClient]);

  const auth: Auth = {
    state,
    signedIn: async (res) => {
      await saveSession(res);
      setState({ status: 'in', user: res.user });
    },
    logout: async () => {
      const refreshToken = currentRefreshToken();
      if (refreshToken) await post('/auth/logout', { refreshToken }).catch(() => undefined);
      await clearSession();
      queryClient.clear();
      setState({ status: 'out' });
    },
  };
  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth() outside <AuthProvider>');
  return auth;
}

/** The signed-in user; screens under /member and /trainer only render when there is one. */
export function useUser(): AuthUser {
  const { state } = useAuth();
  if (state.status !== 'in') throw new Error('useUser() without a signed-in user');
  return state.user;
}
