import axios from 'axios';
import type {OAuth2TokenResponse} from '../models/OAuth2TokenResponse';
import {DEFAULT_RETRY, RetryOptions, withRetry} from '../http/retry';

const LEGACY_TOKEN_PATH = '/oauth/v1/token';

export class TokenManager {
    private accessToken?: string;
    private tokenExpiresAt = 0;
    private pending?: Promise<string>;

    constructor(
        private readonly tokenUrl: string,
        private readonly clientId: string,
        private readonly clientSecret: string,
        private readonly timeout = 30000,
        private readonly retry: RetryOptions = DEFAULT_RETRY,
    ) {
    }

    invalidate(): void {
        this.accessToken = undefined;
        this.tokenExpiresAt = 0;
    }

    async getAccessToken(): Promise<string> {
        const now = Math.floor(Date.now() / 1000);
        if (this.accessToken && now < this.tokenExpiresAt - 60) {
            return this.accessToken;
        }
        if (!this.pending) {
            this.pending = this.fetchToken(now).finally(() => {
                this.pending = undefined;
            });
        }
        return this.pending;
    }

    private async fetchToken(now: number): Promise<string> {
        const params = new URLSearchParams({grant_type: 'client_credentials'});
        const headers: Record<string, string> = {'Content-Type': 'application/x-www-form-urlencoded'};
        if (this.tokenUrl.trim().endsWith(LEGACY_TOKEN_PATH)) {
            params.append('clientId', this.clientId);
            params.append('clientSecret', this.clientSecret);
        } else {
            const credentials = `${encodeURIComponent(this.clientId)}:${encodeURIComponent(this.clientSecret)}`;
            headers.Authorization = `Basic ${Buffer.from(credentials).toString('base64')}`;
        }

        const response = await withRetry(
            () => axios.post<OAuth2TokenResponse>(this.tokenUrl, params, {headers, timeout: this.timeout}),
            true,
            this.retry,
        );

        this.accessToken = response.data.access_token;
        this.tokenExpiresAt = now + response.data.expires_in;
        return this.accessToken;
    }
}
