export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  /** What the server has instead, when someone else was faster. */
  readonly current: unknown;

  constructor(status: number, message: string, code?: string, current?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.current = current;
  }
}

/** The server could not be reached at all, or only nginx answered. */
export class OfflineError extends Error {
  constructor() {
    super('Keine Verbindung zu Mundwerk. Prüf dein Internet und versuch es noch einmal.');
  }
}

export interface Session {
  id: string;
  name: string;
  isAdmin: boolean;
  mustChangePassword: boolean;
}

export type UserStatus = 'active' | 'locked' | 'waiting';

export interface User {
  id: string;
  name: string;
  isAdmin: boolean;
  status: UserStatus;
}

export interface StartPassword {
  user: User;
  startPassword: string;
}

type Listener = () => void;
let onSessionProblem: Listener = () => {};

/** Called when the server says that the session ended or its rights changed. */
export function listenForSessionProblems(listener: Listener): void {
  onSessionProblem = listener;
}

const SESSION_CODES = ['unauthenticated', 'password_change_required', 'admin_required'];

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(`/api${path}`, {
      method,
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
      ...(body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (response.status === 204) return undefined as T;
    data = await response.json();
  } catch {
    // While the app restarts, nginx answers with an HTML page instead of JSON.
    throw new OfflineError();
  }
  if (response.ok) return data as T;
  const { error, code, current } = data as { error?: string; code?: string; current?: unknown };
  if (path !== '/session' && code && SESSION_CODES.includes(code)) onSessionProblem();
  throw new ApiError(response.status, error ?? 'Das hat nicht geklappt. Versuch es noch einmal.', code, current);
}
