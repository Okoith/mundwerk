import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ApiError, type Session, listenForSessionProblems, request } from './api.ts';

type State =
  | { status: 'loading' }
  /** With whoever was logged in last on this phone, if anyone was. */
  | { status: 'offline'; session: Session | null }
  | { status: 'anonymous' }
  | { status: 'known'; session: Session };

interface SessionContext {
  state: State;
  setSession(session: Session | null): void;
  /** Asks the server again who is logged in. */
  refresh(): Promise<void>;
}

const REMEMBERED = 'mundwerk-konto';

/** Only so that the shopping list opens without a network. The server never relies on it. */
function remember(session: Session | null): void {
  try {
    if (session && !session.mustChangePassword) localStorage.setItem(REMEMBERED, JSON.stringify(session));
    else localStorage.removeItem(REMEMBERED);
  } catch {
    // Then there is no list without a network.
  }
}

/** Who was logged in last on this device. */
export function recall(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(REMEMBERED) ?? 'null') as Session | null;
  } catch {
    return null;
  }
}

/** A weak network in a shop can take much longer to give up. */
const PATIENCE = 4000;

const Context = createContext<SessionContext | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  const version = useRef(0);

  const setSession = useCallback((session: Session | null) => {
    version.current += 1;
    remember(session);
    setState(session ? { status: 'known', session } : { status: 'anonymous' });
  }, []);

  const goOffline = useCallback(() => setState((current) => (current.status === 'loading' ? { status: 'offline', session: recall() } : current)), []);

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
      else goOffline();
    }
  }, [setSession, goOffline]);

  useEffect(() => {
    void refresh();
    // The answer still counts when it comes later.
    const patience = setTimeout(goOffline, PATIENCE);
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
      clearTimeout(patience);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [refresh, goOffline]);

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
  const session = state.status === 'known' || state.status === 'offline' ? state.session : null;
  if (!session) throw new Error('Page needs a session');
  return session;
}
