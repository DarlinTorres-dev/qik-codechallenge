import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { AuthApi } from './auth-api';
import { isExpired, type Session } from './session';
import type { SessionStorage } from './session-storage';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

export interface AuthContextValue {
  status: AuthStatus;
  session: Session | null;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string, fullName: string): Promise<void>;
  signOut(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** setTimeout cannot wait longer than a signed 32-bit number of milliseconds. */
const MAX_TIMER_MS = 2_147_483_647;
const EXPIRY_SKEW_MS = 30_000;

interface AuthProviderProps {
  api: AuthApi;
  storage: SessionStorage;
  now?: () => number;
  children: ReactNode;
}

/**
 * Owns the session: restores it at launch, creates it on sign-in / sign-up, and ends it on
 * sign-out or when the token expires. The token is kept in secure storage; the rest of the app
 * only ever sees `session` through this context.
 */
export function AuthProvider({ api, storage, now = Date.now, children }: AuthProviderProps) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    let cancelled = false;
    void storage.load().then(async (stored) => {
      if (cancelled) {
        return;
      }
      if (stored && !isExpired(stored, now())) {
        setSession(stored);
        setStatus('signedIn');
        return;
      }
      if (stored) {
        await storage.clear(); // an expired session is useless: do not keep its token around
      }
      if (!cancelled) {
        setStatus('signedOut');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [storage, now]);

  const signOut = useCallback(async () => {
    setSession(null);
    setStatus('signedOut');
    await storage.clear();
  }, [storage]);

  const start = useCallback(
    async (created: Session) => {
      try {
        await storage.save(created);
      } catch {
        // The session still works for this run; it just will not survive a restart.
      }
      setSession(created);
      setStatus('signedIn');
    },
    [storage],
  );

  const signIn = useCallback(
    async (email: string, password: string) => start(await api.login(email, password)),
    [api, start],
  );

  const signUp = useCallback(
    async (email: string, password: string, fullName: string) =>
      start(await api.register(email, password, fullName)),
    [api, start],
  );

  // End the session by itself when the token is about to expire.
  useEffect(() => {
    if (!session) {
      return undefined;
    }
    const wait = Math.min(Math.max(session.expiresAt - EXPIRY_SKEW_MS - now(), 0), MAX_TIMER_MS);
    const timer = setTimeout(() => void signOut(), wait);
    return () => clearTimeout(timer);
  }, [session, now, signOut]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, session, signIn, signUp, signOut }),
    [status, session, signIn, signUp, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return value;
}
