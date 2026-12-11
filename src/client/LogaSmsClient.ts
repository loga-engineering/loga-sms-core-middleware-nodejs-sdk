import * as crypto from 'crypto';
import type {AxiosResponse} from 'axios';
import {HttpClient} from '../http/HttpClient';
import {DEFAULT_RETRY, RetryOptions} from '../http/retry';
import {TokenManager} from '../auth/TokenManager';
import {LogaSmsError} from '../errors/LogaSmsError';
import {LogaSmsApiError} from '../errors/LogaSmsApiError';
import {SmsPriority} from '../models/SmsPriority';
import type {SMSSendRequest} from '../models/SMSSendRequest';
import type {SMSSendResponse} from '../models/SMSSendResponse';
import type {SmsStatusResponse} from '../models/SmsStatusResponse';
import type {
    Account,
    ApiProblem,
    BatchMessage,
    BatchSendResponse,
    Message,
    MessagePage,
    MessageSearch,
    SendMessageRequest,
    SentMessage,
} from '../models/v2';
import type {LogaSmsClientOptions} from './LogaSmsClientOptions';

interface CheckStatusOptions {
  externalRefNo?: string;
  idempotencyKey?: string;
}

const DEFAULT_BASE_URL = 'https://api.sms.loga-apps.com';
const DEFAULT_TIMEOUT_MS = 30000;
const V2_PREFIX = '/api/smsmessaging/v2';

function generateIdempotencyKey(): string {
    return crypto.randomBytes(16).toString('hex');
}

function resolveTimeout(value: number | undefined): number {
    if (value !== undefined && value !== null) {
        if (!Number.isFinite(value) || value <= 0) {
            throw new LogaSmsError(`timeout must be a positive number of milliseconds, got: ${value}`);
        }
        return value;
    }
    const fromEnv = process.env.LOGA_SMS_TIMEOUT_MS;
    if (fromEnv === undefined || fromEnv.trim() === '') {
        return DEFAULT_TIMEOUT_MS;
    }
    const parsed = Number(fromEnv.trim());
    if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new LogaSmsError(`LOGA_SMS_TIMEOUT_MS must be a positive number of milliseconds, got: ${fromEnv}`);
    }
    return parsed;
}

function resolveRetry(value: number | undefined): RetryOptions {
    if (value !== undefined && value !== null) {
        if (!Number.isInteger(value) || value < 0) {
            throw new LogaSmsError(`maxRetries must be 0 or a positive integer, got: ${value}`);
        }
        return {...DEFAULT_RETRY, maxRetries: value};
    }
    const fromEnv = process.env.LOGA_SMS_MAX_RETRIES;
    if (fromEnv === undefined || fromEnv.trim() === '') {
        return DEFAULT_RETRY;
    }
    const parsed = Number(fromEnv.trim());
    if (!Number.isInteger(parsed) || parsed < 0) {
        throw new LogaSmsError(`LOGA_SMS_MAX_RETRIES must be 0 or a positive integer, got: ${fromEnv}`);
    }
    return {...DEFAULT_RETRY, maxRetries: parsed};
}

function loadConfig(options: LogaSmsClientOptions) {
    const baseUrl = options.baseUrl || process.env.LOGA_SMS_BASE_URL || DEFAULT_BASE_URL;
    return {
        clientId: options.clientId || process.env.LOGA_SMS_CLIENT_ID || '',
        clientSecret: options.clientSecret || process.env.LOGA_SMS_CLIENT_SECRET || '',
        apiKey: options.apiKey || process.env.LOGA_SMS_API_KEY || '',
        baseUrl,
        tokenUrl: options.tokenUrl || process.env.LOGA_SMS_TOKEN_URL || `${baseUrl}/oauth/v2/token`,
        defaultSenderName: options.defaultSenderName || process.env.LOGA_SMS_DEFAULT_SENDER_NAME,
        defaultCallbackUrl: options.defaultCallbackUrl || process.env.LOGA_SMS_DEFAULT_CALLBACK_URL,
        timeout: resolveTimeout(options.timeout),
        retry: resolveRetry(options.maxRetries),
    };
}

export class LogaSmsClient {
    private readonly config: ReturnType<typeof loadConfig>;
    private readonly httpClient: HttpClient;
    private readonly tokenManager?: TokenManager;

    constructor(options: LogaSmsClientOptions = {}) {
        this.config = loadConfig(options);

        if (!this.config.apiKey) {
            throw new LogaSmsError('LOGA SMS API Key is required');
        }

        this.httpClient = new HttpClient(this.config.baseUrl, this.config.apiKey, this.config.timeout, this.config.retry);

        if (this.config.clientId && this.config.clientSecret) {
            this.tokenManager = new TokenManager(
                this.config.tokenUrl,
                this.config.clientId,
                this.config.clientSecret,
                this.config.timeout,
                this.config.retry,
            );
        }
    }

    async send(
        to: string,
        message: string,
        options: {
            priority?: SmsPriority;
            senderName?: string;
            callbackUrl?: string;
            idempotencyKey?: string;
        } = {},
    ): Promise<SMSSendResponse> {
        const request: SMSSendRequest = {
            receiverAddress: to,
            message,
            priority: options.priority || SmsPriority.QUEUED,
            senderName: options.senderName || this.config.defaultSenderName,
            callbackUrl: options.callbackUrl || this.config.defaultCallbackUrl,
        };
        const idempotencyKey = options.idempotencyKey || generateIdempotencyKey();
        const response = await this.execute((headers) => this.httpClient.post<SMSSendResponse>(
            '/api/smsmessaging/v1/outbound/send',
            request,
            {...headers, 'Idempotency-Key': idempotencyKey},
        ));
        return response.data;
    }

    async checkStatus(externalRefNoOrOptions: string | CheckStatusOptions): Promise<SmsStatusResponse> {
        const params: Record<string, string> = {};
        if (typeof externalRefNoOrOptions === 'string') {
            params.externalRefNo = externalRefNoOrOptions;
        } else {
            if (externalRefNoOrOptions.externalRefNo) {
                params.externalRefNo = externalRefNoOrOptions.externalRefNo;
            } else if (externalRefNoOrOptions.idempotencyKey) {
                params.idempotencyKey = externalRefNoOrOptions.idempotencyKey;
            } else {
                throw new LogaSmsError('Either externalRefNo or idempotencyKey is required');
            }
        }
        const response = await this.execute((headers) => this.httpClient.get<SmsStatusResponse>(
            '/api/smsmessaging/v1/status',
            headers,
            params,
        ));
        return response.data;
    }

    async sendMessage(request: SendMessageRequest, options: {idempotencyKey?: string} = {}): Promise<SentMessage> {
        const payload: SendMessageRequest = {
            ...request,
            senderName: request.senderName ?? this.config.defaultSenderName,
            callbackUrl: request.callbackUrl ?? this.config.defaultCallbackUrl,
        };
        const idempotencyKey = options.idempotencyKey || crypto.randomUUID();
        const response = await this.execute((headers) => this.httpClient.post<Message>(
            `${V2_PREFIX}/messages`,
            payload,
            {...headers, 'Idempotency-Key': idempotencyKey},
        ));
        return {...response.data, replayed: response.headers['idempotency-replayed'] === 'true'};
    }

    async sendBatch(messages: BatchMessage[]): Promise<BatchSendResponse> {
        if (!messages.length) {
            throw new LogaSmsError('messages cannot be empty');
        }
        const response = await this.execute((headers) => this.httpClient.post<BatchSendResponse>(
            `${V2_PREFIX}/messages/batch`,
            {messages},
            headers,
            true,
        ));
        return response.data;
    }

    async getMessage(messageId: string): Promise<Message> {
        if (!messageId) {
            throw new LogaSmsError('messageId is required');
        }
        const response = await this.execute((headers) => this.httpClient.get<Message>(
            `${V2_PREFIX}/messages/${encodeURIComponent(messageId)}`,
            headers,
        ));
        return response.data;
    }

    async searchMessages(search: MessageSearch = {}): Promise<MessagePage> {
        const params: Record<string, string> = {};
        for (const [name, value] of Object.entries(search)) {
            if (value !== undefined && value !== null && value !== '') {
                params[name] = value instanceof Date ? value.toISOString() : String(value);
            }
        }
        const response = await this.execute((headers) => this.httpClient.get<MessagePage>(
            `${V2_PREFIX}/messages`,
            headers,
            params,
        ));
        return response.data;
    }

    async getAccount(): Promise<Account> {
        const response = await this.execute((headers) => this.httpClient.get<Account>(`${V2_PREFIX}/account`, headers));
        return response.data;
    }

    private async execute<T>(call: (headers: Record<string, string>) => Promise<AxiosResponse<T>>): Promise<AxiosResponse<T>> {
        try {
            try {
                return await call(await this.authorizationHeaders());
            } catch (error: unknown) {
                if (!this.tokenManager || statusOf(error) !== 401) {
                    throw error;
                }
                this.tokenManager.invalidate();
                return await call(await this.authorizationHeaders());
            }
        } catch (error: unknown) {
            throw normalizeError(error);
        }
    }

    private async authorizationHeaders(): Promise<Record<string, string>> {
        if (!this.tokenManager) {
            return {};
        }
        return {Authorization: `Bearer ${await this.tokenManager.getAccessToken()}`};
    }
}

function statusOf(error: unknown): number | undefined {
    if (error && typeof error === 'object' && 'response' in error) {
        return (error as {response?: {status?: number}}).response?.status;
    }
    return undefined;
}

function normalizeError(error: unknown): Error {
    if (error instanceof LogaSmsError) {
        return error;
    }
    if (error && typeof error === 'object' && 'response' in error) {
        const resp = (error as {response?: AxiosResponse}).response;
        const data = resp?.data;
        const body = typeof data === 'string' ? data : JSON.stringify(data);
        if (isProblem(data)) {
            const retryAfter = Number(resp?.headers?.['retry-after']);
            return new LogaSmsApiError(data, resp!.status, body, Number.isFinite(retryAfter) ? retryAfter : undefined);
        }
        return new LogaSmsError(data?.message || data?.error || body || 'Unknown API error', resp?.status, body);
    }
    if (error instanceof Error) return error;
    return new LogaSmsError(String(error));
}

function isProblem(data: unknown): data is ApiProblem {
    return !!data && typeof data === 'object' && typeof (data as ApiProblem).code === 'string'
        && typeof (data as ApiProblem).status === 'number';
}
