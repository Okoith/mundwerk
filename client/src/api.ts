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
  /** Whether the server can tidy up recipes at all. */
  canTidy: boolean;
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

/** With this Claude acts for an account. */
export interface McpKey {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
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
  throw refusal(path, response.status, data);
}

function refusal(path: string, status: number, data: unknown): ApiError {
  const { error, code, current } = data as { error?: string; code?: string; current?: unknown };
  if (path !== '/session' && code && SESSION_CODES.includes(code)) onSessionProblem();
  return new ApiError(status, error ?? 'Das hat nicht geklappt. Versuch es noch einmal.', code, current);
}

/** Several people may be waiting for theirs. */
const MAKING_A_FILE = 120_000;

/** Gets a file that the server makes right now. */
export async function download(path: string): Promise<Blob> {
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(`/api${path}`, { cache: 'no-store', signal: AbortSignal.timeout(MAKING_A_FILE) });
    if (response.ok) return await response.blob();
    data = await response.json();
  } catch {
    throw new OfflineError();
  }
  throw refusal(path, response.status, data);
}

/** Without any progress for this long the connection counts as lost. */
const STALLED = 45_000;
/** Several people may be waiting for the server to work on their photos. */
const PROCESSING = 120_000;

/** Sends a file. Unlike "fetch", this way of asking can say how far it got. */
export function upload<T>(path: string, file: Blob, onProgress: (share: number) => void, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const call = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout>;
    const wait = (time: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => call.abort(), time);
    };
    const cancel = () => call.abort();
    call.upload.onprogress = ({ loaded, total }) => {
      wait(loaded < total ? STALLED : PROCESSING);
      onProgress(total ? loaded / total : 0);
    };
    call.onloadend = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      let data: unknown;
      try {
        data = JSON.parse(call.responseText);
      } catch {
        // Cancelled, no network, or only nginx answered.
        reject(new OfflineError());
        return;
      }
      if (call.status >= 200 && call.status < 300) resolve(data as T);
      else reject(refusal(path, call.status, data));
    };
    if (signal.aborted) return reject(new OfflineError());
    signal.addEventListener('abort', cancel);
    call.open('POST', `/api${path}`);
    call.setRequestHeader('Content-Type', 'application/octet-stream');
    wait(STALLED);
    call.send(file);
  });
}
