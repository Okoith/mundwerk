/** An error whose message is meant for the person using the app. */
export class HttpError extends Error {
  readonly status: number;
  /** Lets the client react to a case without comparing texts. */
  readonly code: string | undefined;
  readonly retryAfter: number | undefined;

  constructor(status: number, message: string, details: { code?: string; retryAfter?: number } = {}) {
    super(message);
    this.status = status;
    this.code = details.code;
    this.retryAfter = details.retryAfter;
  }
}

/** Why a stage did not work. The texts for people are in stage-messages.ts. */
export class StageError extends Error {
  readonly code: string;
  /** The service may only be starting. Worth waiting for a moment. */
  readonly isTemporary: boolean;

  constructor(code: string, { isTemporary = false, cause }: { isTemporary?: boolean; cause?: unknown } = {}) {
    super(code, { cause });
    this.code = code;
    this.isTemporary = isTemporary;
  }
}
