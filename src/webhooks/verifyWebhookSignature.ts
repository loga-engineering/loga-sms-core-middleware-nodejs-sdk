import * as crypto from 'crypto';
import type {WebhookEvent} from '../models/v2';

export const SIGNATURE_HEADER = 'loga-signature';
export const TIMESTAMP_HEADER = 'loga-timestamp';
export const DEFAULT_TOLERANCE_SECONDS = 300;

type HeaderBag = Record<string, string | string[] | undefined> | Headers;

export interface VerifyOptions {
    toleranceSeconds?: number;
    now?: number;
}

export function signWebhookPayload(apiKey: string, timestamp: number, rawBody: string | Buffer): string {
    return 'v1=' + crypto.createHmac('sha256', apiKey)
        .update(`${timestamp}.`)
        .update(rawBody)
        .digest('hex');
}

export function verifyWebhookSignature(rawBody: string | Buffer, headers: HeaderBag, apiKey: string,
                                       options: VerifyOptions = {}): boolean {
    const signature = header(headers, SIGNATURE_HEADER);
    const timestamp = Number(header(headers, TIMESTAMP_HEADER));
    if (!rawBody || !signature || !apiKey || !Number.isInteger(timestamp)) {
        return false;
    }
    const now = options.now ?? Math.floor(Date.now() / 1000);
    if (Math.abs(now - timestamp) > (options.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS)) {
        return false;
    }
    const expected = Buffer.from(signWebhookPayload(apiKey, timestamp, rawBody));
    const received = Buffer.from(signature.trim());
    return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

export function parseWebhookEvent(rawBody: string | Buffer): WebhookEvent {
    return JSON.parse(rawBody.toString()) as WebhookEvent;
}

function header(headers: HeaderBag, name: string): string | undefined {
    if (typeof (headers as Headers).get === 'function') {
        return (headers as Headers).get(name) ?? undefined;
    }
    const entry = Object.entries(headers as Record<string, string | string[] | undefined>)
        .find(([key]) => key.toLowerCase() === name);
    const value = entry?.[1];
    return Array.isArray(value) ? value[0] : value;
}
