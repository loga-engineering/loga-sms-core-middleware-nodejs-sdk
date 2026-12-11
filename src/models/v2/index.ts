import type {SmsPriority} from '../SmsPriority';

export type MessageStatus = 'PENDING' | 'QUEUED' | 'SENT' | 'FAILED' | 'ERROR';

export interface SendMessageRequest {
    receiverAddress: string;
    message: string;
    senderName?: string;
    priority?: SmsPriority | `${SmsPriority}`;
    clientReference?: string;
    metadata?: Record<string, string>;
    callbackUrl?: string;
}

export interface BatchMessage extends SendMessageRequest {
    idempotencyKey: string;
}

export interface MessageError {
    code: string;
    message?: string;
    providerCode?: string | null;
}

export interface Message {
    messageId: string;
    status: MessageStatus;
    receiverAddress: string;
    senderName?: string | null;
    priority: `${SmsPriority}`;
    route?: 'LOCAL' | 'INTERNATIONAL' | null;
    segments?: number | null;
    encoding?: 'GSM7' | 'UCS2' | null;
    clientReference?: string | null;
    metadata?: Record<string, string> | null;
    error?: MessageError | null;
    createdAt: string;
    updatedAt: string;
    sentAt?: string | null;
}

export interface SentMessage extends Message {
    replayed: boolean;
}

export interface FieldError {
    field: string;
    message: string;
}

export interface ApiProblem {
    type?: string;
    title?: string;
    status: number;
    detail?: string;
    instance?: string;
    code: string;
    traceId?: string;
    errors?: FieldError[];
    [property: string]: unknown;
}

export interface BatchItemResult {
    index: number;
    idempotencyKey: string;
    httpStatus: number;
    result?: Message | null;
    problem?: ApiProblem | null;
}

export interface BatchSendResponse {
    accepted: number;
    rejected: number;
    results: BatchItemResult[];
}

export interface MessageSearch {
    idempotencyKey?: string;
    clientReference?: string;
    status?: MessageStatus;
    receiverAddress?: string;
    from?: Date | string;
    until?: Date | string;
    page?: number;
    size?: 5 | 10 | 20 | 50 | 100;
}

export interface MessagePage {
    items: Message[];
    page: number;
    size: number;
    totalItems: number;
    totalPages: number;
}

export interface Account {
    clientId: string;
    applicationName: string;
    billing: string;
    scopes: string[];
    allowedPriorities: Array<'INSTANT' | 'TRANSACTION' | 'CAMPAIGN'>;
    rateLimits: {perMinute: number; perHour: number; perDay: number};
    usage: {minute: number; hour: number; day: number};
}

export type WebhookEventType = 'sms.message.sent' | 'sms.message.failed' | 'sms.message.updated';

export interface WebhookEvent {
    eventId: string;
    eventType: WebhookEventType;
    apiVersion: string;
    createdAt: string;
    data: Message;
}
