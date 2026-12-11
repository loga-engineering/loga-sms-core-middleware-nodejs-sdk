import {parseWebhookEvent, signWebhookPayload, verifyWebhookSignature} from '../index';

const BODY = '{"eventId":"0b6f5f1e","eventType":"sms.message.sent","apiVersion":"2","createdAt":"2026-12-07T10:15:35Z","data":{"messageId":"LOGA-SMS-1","status":"SENT"}}';
const SIGNATURE = 'v1=37849b192e2cc466d79ca4fc79bf3573ce3da7eb1ebcd2efde0fb04a3d0c5812';
const TIMESTAMP = 1765102530;

describe('verifyWebhookSignature', () => {
    const headers = {'Loga-Signature': SIGNATURE, 'Loga-Timestamp': String(TIMESTAMP)};

    it('matches the server algorithm', () => {
        expect(signWebhookPayload('test-api-key', TIMESTAMP, BODY)).toBe(SIGNATURE);
    });

    it('accepts a valid signature from a string, a Buffer or a Headers object', () => {
        expect(verifyWebhookSignature(BODY, headers, 'test-api-key', {now: TIMESTAMP + 10})).toBe(true);
        expect(verifyWebhookSignature(Buffer.from(BODY), {'loga-signature': [SIGNATURE], 'loga-timestamp': String(TIMESTAMP)}, 'test-api-key', {now: TIMESTAMP})).toBe(true);
        expect(verifyWebhookSignature(BODY, new Headers(headers), 'test-api-key', {now: TIMESTAMP})).toBe(true);
    });

    it('rejects tampering, wrong keys and stale timestamps', () => {
        expect(verifyWebhookSignature(`${BODY} `, headers, 'test-api-key', {now: TIMESTAMP})).toBe(false);
        expect(verifyWebhookSignature(BODY, headers, 'other-key', {now: TIMESTAMP})).toBe(false);
        expect(verifyWebhookSignature(BODY, headers, 'test-api-key', {now: TIMESTAMP + 301})).toBe(false);
        expect(verifyWebhookSignature(BODY, {'Loga-Timestamp': String(TIMESTAMP)}, 'test-api-key', {now: TIMESTAMP})).toBe(false);
        expect(verifyWebhookSignature(BODY, {...headers, 'Loga-Signature': 'v1=00'}, 'test-api-key', {now: TIMESTAMP})).toBe(false);
    });

    it('parses the event', () => {
        expect(parseWebhookEvent(BODY).data.messageId).toBe('LOGA-SMS-1');
    });
});
