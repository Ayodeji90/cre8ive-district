/**
 * How long a request may go without a complete response before it is aborted.
 * Generous enough for a cold backend or a slow mobile link, short enough that
 * a dead connection fails while the user is still looking at the screen.
 */
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

export interface ApiClientOptions {
  baseUrl?: string;
  getAccessToken?: () => Promise<string | null>;
  /**
   * Abort a request that has produced no response after this long. Set to `0`
   * to disable the timeout (e.g. for a deliberately long-lived call).
   */
  timeoutMs?: number;
}

export interface ApiRequestOptions {
  /** Overrides the client timeout for a single call. `0` disables it. */
  timeoutMs?: number;
}

export interface ApiErrorShape {
  code?: string;
  message: string;
  status: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(error: ApiErrorShape) {
    super(error.message);
    this.name = "ApiError";
    this.status = error.status;
    this.code = error.code;
  }
}

/**
 * The request was aborted by the client's own timeout, not by the server and
 * not by a caller-supplied signal. `status` is synthesized (504) because no
 * HTTP response was ever received.
 */
export class ApiTimeoutError extends ApiError {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super({
      status: 504,
      code: "timeout",
      message: "The request timed out. Check your connection and try again.",
    });
    this.name = "ApiTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private getAccessToken?: ApiClientOptions["getAccessToken"];

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
    this.getAccessToken = options.getAccessToken;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  setAccessTokenProvider(provider?: ApiClientOptions["getAccessToken"]): void {
    this.getAccessToken = provider;
  }

  async request<TResponse>(
    path: string,
    init: RequestInit = {},
    options: ApiRequestOptions = {},
  ): Promise<TResponse> {
    const token = await this.getAccessToken?.();
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", `Bearer ${token}`);

    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    // Our own controller, rather than `AbortSignal.timeout`, so a timeout can be
    // told apart from the caller abandoning the request.
    const controller = new AbortController();
    const callerSignal = init.signal ?? undefined;
    let timedOut = false;

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;

    const abortFromCaller = () => controller.abort();
    if (callerSignal?.aborted) controller.abort();
    callerSignal?.addEventListener("abort", abortFromCaller);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { detail?: string; message?: string; code?: string } | null;
        throw new ApiError({
          status: response.status,
          code: payload?.code,
          message: payload?.detail ?? payload?.message ?? `Request failed (${response.status})`,
        });
      }
      if (response.status === 204) return undefined as TResponse;
      // Still inside `try`, so the timer also covers a body that stalls mid-read.
      return (await response.json()) as TResponse;
    } catch (error) {
      if (timedOut) throw new ApiTimeoutError(timeoutMs);
      throw error;
    } finally {
      if (timer !== null) clearTimeout(timer);
      callerSignal?.removeEventListener("abort", abortFromCaller);
    }
  }
}

export const apiClient = new ApiClient();
