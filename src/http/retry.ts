export interface RetryOptions {
    /** Retries after the first attempt. 0 disables retrying. */
    maxRetries: number;
    /** Delay before the first retry; it doubles at each retry, with jitter, up to maxBackoffMs. */
    initialBackoffMs: number;
    maxBackoffMs: number;
}

export const DEFAULT_RETRY: RetryOptions = {maxRetries: 2, initialBackoffMs: 500, maxBackoffMs: 5000};
export const MAX_RETRY_AFTER_MS = 10000;

const RETRYABLE_STATUSES = new Set([502, 503, 504]);
const NOT_SENT_CODES = new Set(['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN']);
const MAYBE_SENT_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EPIPE', 'ERR_SOCKET_CONNECTION_TIMEOUT']);

interface ErrorShape {
    code?: string;
    response?: {status?: number; headers?: Record<string, unknown>};
}

/**
 * Connection failures where the request never left the client are always retried. HTTP 502/503/504,
 * timeouts and resets are retried only when replaying is safe (GET, token request, send with an
 * Idempotency-Key, batch whose items carry their own keys).
 */
export function isRetryable(error: unknown, replaySafe: boolean): boolean {
    if (!error || typeof error !== 'object') {
        return false;
    }
    const {code, response} = error as ErrorShape;
    if (response) {
        return replaySafe && RETRYABLE_STATUSES.has(response.status ?? 0);
    }
    if (code && NOT_SENT_CODES.has(code)) {
        return true;
    }
    return replaySafe && !!code && MAYBE_SENT_CODES.has(code);
}

export function retryDelayMs(options: RetryOptions, retry: number, error: unknown): number {
    const header = (error as ErrorShape | undefined)?.response?.headers?.['retry-after'];
    const seconds = typeof header === 'string' && header.trim() !== '' ? Number(header) : NaN;
    if (Number.isFinite(seconds) && seconds >= 0) {
        const ms = seconds * 1000;
        return ms > MAX_RETRY_AFTER_MS ? -1 : ms;
    }
    const ceiling = Math.min(options.maxBackoffMs, options.initialBackoffMs * 2 ** Math.min(retry - 1, 20));
    return Math.round(ceiling / 2 + Math.random() * (ceiling / 2));
}

export async function withRetry<T>(
    call: () => Promise<T>,
    replaySafe: boolean,
    options: RetryOptions,
    sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
    for (let retry = 1; ; retry++) {
        try {
            return await call();
        } catch (error: unknown) {
            if (retry > options.maxRetries || !isRetryable(error, replaySafe)) {
                throw error;
            }
            const delay = retryDelayMs(options, retry, error);
            if (delay < 0) {
                throw error;
            }
            await sleep(delay);
        }
    }
}
