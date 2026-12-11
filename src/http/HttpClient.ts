import axios, {AxiosInstance, AxiosResponse} from 'axios';
import {DEFAULT_RETRY, RetryOptions, withRetry} from './retry';

export class HttpClient {
    private readonly client: AxiosInstance;

    constructor(baseURL: string, apiKey: string, timeout = 30000, private readonly retry: RetryOptions = DEFAULT_RETRY) {
        this.client = axios.create({
            baseURL,
            timeout,
            headers: {
                'Content-Type': 'application/json',
                'X-API-KEY': apiKey,
            },
        });
    }

    /** Replayed on transient errors only when replaySafe (Idempotency-Key, keyed batch). */
    post<T>(url: string, data: unknown, headers: Record<string, string>, replaySafe = 'Idempotency-Key' in headers): Promise<AxiosResponse<T>> {
        return withRetry(() => this.client.post<T>(url, data, {headers}), replaySafe, this.retry);
    }

    get<T>(url: string, headers: Record<string, string>, params?: Record<string, string>): Promise<AxiosResponse<T>> {
        return withRetry(() => this.client.get<T>(url, {headers, params}), true, this.retry);
    }
}
