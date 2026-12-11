export interface LogaSmsClientOptions {
    clientId?: string;
    clientSecret?: string;
    apiKey?: string;
    baseUrl?: string;
    tokenUrl?: string;
    defaultSenderName?: string;
    defaultCallbackUrl?: string;
    /** Request timeout in milliseconds (token and API calls). Defaults to LOGA_SMS_TIMEOUT_MS, then 30000. */
    timeout?: number;
    /**
     * Retries on transient errors (connection refused, timeout, HTTP 502/503/504). Defaults to
     * LOGA_SMS_MAX_RETRIES, then 2. 0 disables retrying.
     */
    maxRetries?: number;
}
