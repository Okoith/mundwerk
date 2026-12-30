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
