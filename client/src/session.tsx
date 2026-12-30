import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ApiError, type Session, listenForSessionProblems, request } from './api.ts';

type State =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'anonymous' }
  | { status: 'known'; session: Session };

interface SessionContext {
  state: State;
  setSession(session: Session | null): void;
  /** Asks the server again who is logged in. */
  refresh(): Promise<void>;
}

const Context = createContext<SessionContext | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  const version = useRef(0);

  const setSession = useCallback((session: Session | null) => {
    version.current += 1;
    setState(session ? { status: 'known', session } : { status: 'anonymous' });
  }, []);

  const refresh = useCallback(async () => {
    const asked = version.current;
    // A late answer must not undo a login or logout that happened meanwhile.
    const outdated = () => asked !== version.current;
    try {
      const session = await request<Session>('GET', '/session');
      if (!outdated()) setSession(session);
    } catch (error) {
      if (outdated()) return;
      if (error instanceof ApiError && error.status === 401) setSession(null);
      // Without a network nobody knows whether the session is still good. Whoever is
      // using the app or typing a password stays there, only a fresh start shows the notice.
      else setState((current) => (current.status === 'loading' ? { status: 'offline' } : current));
    }
  }, [setSession]);

  useEffect(() => {
    void refresh();
    listenForSessionProblems(() => void refresh());
    // An installed app stays open in the background for days. Coming back to it counts
    // as use and extends the session.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const onOnline = () => void refresh();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [refresh]);

  return <Context value={{ state, setSession, refresh }}>{children}</Context>;
}

export function useSessionState(): SessionContext {
  const context = useContext(Context);
  if (!context) throw new Error('SessionProvider is missing');
  return context;
}

/** For pages that are only shown to people who are logged in. */
export function useSession(): Session {
  const { state } = useSessionState();
  if (state.status !== 'known') throw new Error('Page needs a session');
  return state.session;
}
