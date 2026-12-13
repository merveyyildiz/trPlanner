import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { AuthResponse, MeResponse, UserDto } from '@trplanner/shared';

import { apiClient, setSessionExpiredHandler, type ApiError } from '@/api/client';
import { notificationAdapter } from '@/features/reminders/notifications/notifications-adapter';
import { stopRemindersAndCancelAll } from '@/features/reminders/reminder-lifecycle';
import {
  clearAll,
  getCachedUser,
  getRefreshToken,
  setAccessToken,
  setCachedUser,
  setRefreshToken,
} from '@/api/token-store';

export type AuthState =
  | { status: 'loading' }
  | { status: 'authenticated'; user: UserDto }
  | { status: 'unauthenticated' };

type ActionResult = { error?: ApiError };

export type AuthContextValue = AuthState & {
  login: (email: string, password: string) => Promise<ActionResult>;
  register: (email: string, password: string, displayName: string) => Promise<ActionResult>;
  resetPassword: (email: string, code: string, newPassword: string) => Promise<ActionResult>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    setSessionExpiredHandler(() => {
      // The OS keeps scheduled notifications after sign-out; cancel before the state flips.
      void stopRemindersAndCancelAll(notificationAdapter);
      setState({ status: 'unauthenticated' });
    });
    return () => setSessionExpiredHandler(null);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function restore(): Promise<void> {
      const cached = await getCachedUser();
      if (cancelled) {
        return;
      }
      if (cached === null) {
        setState({ status: 'unauthenticated' });
        return;
      }
      // Trust the cached session immediately so a trip abroad without signal still opens.
      setState({ status: 'authenticated', user: cached });

      // Offline or server errors keep the cached session; only a refused refresh signs out,
      // and the API client reports that through the session-expired handler.
      const result = await apiClient.getAuth<MeResponse>('/auth/me');
      if (cancelled || 'error' in result) {
        return;
      }
      await setCachedUser(result.data.user);
      if (!cancelled) {
        setState({ status: 'authenticated', user: result.data.user });
      }
    }

    void restore();
    return () => {
      cancelled = true;
    };
  }, []);

  const adoptSession = useCallback(async (response: AuthResponse): Promise<void> => {
    await setAccessToken(response.accessToken);
    await setRefreshToken(response.refreshToken);
    await setCachedUser(response.user);
    setState({ status: 'authenticated', user: response.user });
  }, []);

  const submit = useCallback(
    async (path: string, body: object): Promise<ActionResult> => {
      const result = await apiClient.post<AuthResponse>(path, body);
      if ('error' in result) {
        return { error: result.error };
      }
      await adoptSession(result.data);
      return {};
    },
    [adoptSession],
  );

  const login = useCallback(
    (email: string, password: string) => submit('/auth/login', { email, password }),
    [submit],
  );

  const register = useCallback(
    (email: string, password: string, displayName: string) =>
      submit('/auth/register', { email, password, displayName }),
    [submit],
  );

  const resetPassword = useCallback(
    (email: string, code: string, newPassword: string) =>
      submit('/auth/password-reset/confirm', { email, code, newPassword }),
    [submit],
  );

  const logout = useCallback(async (): Promise<void> => {
    // Best effort: offline logout still signs out locally; the server session then expires on its own.
    await apiClient.postAuth<undefined>('/auth/logout', async () => ({
      refreshToken: (await getRefreshToken()) ?? '',
    }));
    await stopRemindersAndCancelAll(notificationAdapter);
    await clearAll();
    setState({ status: 'unauthenticated' });
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, login, register, resetPassword, logout }),
    [state, login, register, resetPassword, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (context === null) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return context;
}
