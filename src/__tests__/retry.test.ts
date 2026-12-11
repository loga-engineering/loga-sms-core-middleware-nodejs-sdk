import * as http from 'http';
import * as net from 'net';
import type {AddressInfo} from 'net';
import {LogaSmsClient} from '../index';
import {DEFAULT_RETRY, isRetryable, retryDelayMs, withRetry} from '../http/retry';

const noSleep = () => Promise.resolve();
const fast = {maxRetries: 2, initialBackoffMs: 1, maxBackoffMs: 2};

describe('retry', () => {
    it('retries connection refused even when replay is not safe', () => {
        expect(isRetryable({code: 'ECONNREFUSED'}, false)).toBe(true);
    });

    it('retries timeouts and 503 only when replay is safe', () => {
        expect(isRetryable({code: 'ECONNABORTED'}, false)).toBe(false);
        expect(isRetryable({code: 'ECONNABORTED'}, true)).toBe(true);
        expect(isRetryable({response: {status: 503}}, false)).toBe(false);
        expect(isRetryable({response: {status: 503}}, true)).toBe(true);
    });

    it('never retries client errors', () => {
        expect(isRetryable({response: {status: 400}}, true)).toBe(false);
        expect(isRetryable({response: {status: 500}}, true)).toBe(false);
    });

    it('honours Retry-After up to ten seconds', () => {
        expect(retryDelayMs(DEFAULT_RETRY, 1, {response: {headers: {'retry-after': '2'}}})).toBe(2000);
        expect(retryDelayMs(DEFAULT_RETRY, 1, {response: {headers: {'retry-after': '60'}}})).toBe(-1);
        const delay = retryDelayMs(DEFAULT_RETRY, 2, {code: 'ECONNREFUSED'});
        expect(delay).toBeGreaterThanOrEqual(500);
        expect(delay).toBeLessThanOrEqual(1000);
    });

    it('stops after maxRetries', async () => {
        let calls = 0;
        await expect(withRetry(() => {
            calls++;
            return Promise.reject({code: 'ECONNREFUSED'});
        }, false, fast, noSleep)).rejects.toEqual({code: 'ECONNREFUSED'});
        expect(calls).toBe(3);
    });

    it('0 retries disables retrying', async () => {
        let calls = 0;
        await expect(withRetry(() => {
            calls++;
            return Promise.reject({code: 'ECONNREFUSED'});
        }, true, {...fast, maxRetries: 0}, noSleep)).rejects.toBeDefined();
        expect(calls).toBe(1);
    });
});

describe('LogaSmsClient retry', () => {
    let server: http.Server;
    let baseUrl: string;
    let statuses: number[];
    let sends: string[];

    beforeEach(async () => {
        statuses = [];
        sends = [];
        server = http.createServer((req, res) => {
            req.resume();
            req.on('end', () => {
                if (req.url?.startsWith('/oauth')) {
                    res.writeHead(200, {'Content-Type': 'application/json'});
                    res.end(JSON.stringify({access_token: 't', token_type: 'Bearer', expires_in: 3600}));
                    return;
                }
                sends.push(String(req.headers['idempotency-key']));
                const status = statuses.shift() ?? 202;
                res.writeHead(status, {'Content-Type': 'application/json'});
                res.end(JSON.stringify(status === 202 ? {messageId: 'M-1', status: 'QUEUED'} : {}));
            });
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterEach(async () => {
        await new Promise((resolve) => server.close(resolve));
    });

    const client = (maxRetries = 2) => new LogaSmsClient({baseUrl, apiKey: 'k', clientId: 'c', clientSecret: 's', maxRetries});

    it('replays a send on 503 with the same Idempotency-Key', async () => {
        statuses = [503, 502];
        const sent = await client().sendMessage({receiverAddress: '74007045', message: 'hello'});
        expect(sent.messageId).toBe('M-1');
        expect(sends).toHaveLength(3);
        expect(new Set(sends).size).toBe(1);
    });

    it('reports the failure once retries are exhausted', async () => {
        statuses = [503, 503, 503];
        await expect(client(1).sendMessage({receiverAddress: '74007045', message: 'hello'})).rejects.toBeDefined();
        expect(sends).toHaveLength(2);
    });

    it('retries connection refused', async () => {
        const closed = await new Promise<number>((resolve) => {
            const probe = net.createServer().listen(0, '127.0.0.1', () => {
                const {port} = probe.address() as AddressInfo;
                probe.close(() => resolve(port));
            });
        });
        const started = Date.now();
        await expect(new LogaSmsClient({baseUrl: `http://127.0.0.1:${closed}`, apiKey: 'k', maxRetries: 1})
            .getAccount()).rejects.toThrow();
        expect(Date.now() - started).toBeGreaterThanOrEqual(200);
    });
});
