import * as http from 'http';
import type {AddressInfo} from 'net';
import {LogaSmsApiError, LogaSmsClient, LogaSmsError, SmsPriority} from '../index';

interface Recorded {
    method: string;
    path: string;
    query: string;
    headers: http.IncomingHttpHeaders;
    body: string;
}

type Responder = (req: Recorded, res: http.ServerResponse) => void;

const MESSAGE = {
    messageId: 'LOGA-SMS-20261207-101530-8F2A4C7E',
    status: 'QUEUED',
    receiverAddress: '22370000000',
    priority: 'INSTANT',
    clientReference: 'ORDER-42',
    metadata: {orderId: '42'},
    createdAt: '2026-12-07T10:15:30Z',
    updatedAt: '2026-12-07T10:15:30Z',
};

function json(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
    res.writeHead(status, {'Content-Type': 'application/json', ...headers});
    res.end(JSON.stringify(body));
}

describe('LogaSmsClient V2', () => {
    let server: http.Server;
    let baseUrl: string;
    let requests: Recorded[];
    let routes: Record<string, Responder>;
    let tokens: number;

    beforeEach(async () => {
        requests = [];
        tokens = 0;
        routes = {
            'POST /oauth/v2/token': (_req, res) => json(res, 200, {access_token: `token-${++tokens}`, token_type: 'Bearer', expires_in: 3600}),
        };
        server = http.createServer((req, res) => {
            let body = '';
            req.on('data', (chunk) => (body += chunk));
            req.on('end', () => {
                const url = new URL(req.url ?? '/', 'http://localhost');
                const recorded = {method: req.method ?? '', path: url.pathname, query: url.search.slice(1), headers: req.headers, body};
                requests.push(recorded);
                const responder = routes[`${req.method} ${url.pathname}`];
                responder ? responder(recorded, res) : json(res, 404, {});
            });
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterEach(async () => {
        await new Promise((resolve) => server.close(resolve));
    });

    const client = () => new LogaSmsClient({clientId: 'client-1', clientSecret: 's3cr:t', apiKey: 'api-key-1', baseUrl, defaultSenderName: 'LOGA'});

    it('authenticates with HTTP Basic and sends the Idempotency-Key', async () => {
        routes['POST /api/smsmessaging/v2/messages'] = (_req, res) => json(res, 202, MESSAGE, {'Idempotency-Replayed': 'true'});

        const message = await client().sendMessage(
            {receiverAddress: '+22370000000', message: 'Votre code est 482913', priority: SmsPriority.INSTANT, metadata: {orderId: '42'}},
            {idempotencyKey: 'key-1'},
        );

        expect(requests[0].headers.authorization).toBe(`Basic ${Buffer.from('client-1:s3cr%3At').toString('base64')}`);
        expect(requests[0].body).toBe('grant_type=client_credentials');
        expect(requests[1].headers.authorization).toBe('Bearer token-1');
        expect(requests[1].headers['x-api-key']).toBe('api-key-1');
        expect(requests[1].headers['idempotency-key']).toBe('key-1');
        expect(JSON.parse(requests[1].body)).toEqual({
            receiverAddress: '+22370000000',
            message: 'Votre code est 482913',
            priority: 'INSTANT',
            metadata: {orderId: '42'},
            senderName: 'LOGA',
        });
        expect(message.messageId).toBe(MESSAGE.messageId);
        expect(message.replayed).toBe(true);
    });

    it('turns problem details into LogaSmsApiError', async () => {
        routes['POST /api/smsmessaging/v2/messages'] = (_req, res) => {
            res.writeHead(429, {'Content-Type': 'application/problem+json', 'Retry-After': '42'});
            res.end(JSON.stringify({title: 'Rate limit exceeded', status: 429, code: 'RATE_LIMIT_EXCEEDED', traceId: 'abc123', errors: []}));
        };

        const error = await client().sendMessage({receiverAddress: '70000000', message: 'Bonjour'}).catch((e) => e);

        expect(error).toBeInstanceOf(LogaSmsApiError);
        expect(error).toBeInstanceOf(LogaSmsError);
        expect(error.code).toBe('RATE_LIMIT_EXCEEDED');
        expect(error.statusCode).toBe(429);
        expect(error.traceId).toBe('abc123');
        expect(error.retryAfter).toBe(42);
        expect(error.retryable).toBe(true);
    });

    it('retries once with a fresh token after a 401', async () => {
        let calls = 0;
        routes['GET /api/smsmessaging/v2/messages/LOGA-SMS-1'] = (_req, res) =>
            ++calls === 1 ? json(res, 401, {status: 401, code: 'UNAUTHENTICATED'}) : json(res, 200, MESSAGE);

        const message = await client().getMessage('LOGA-SMS-1');

        expect(message.messageId).toBe(MESSAGE.messageId);
        expect(tokens).toBe(2);
        expect(requests[requests.length - 1].headers.authorization).toBe('Bearer token-2');
    });

    it('serialises search criteria', async () => {
        routes['GET /api/smsmessaging/v2/messages'] = (_req, res) =>
            json(res, 200, {items: [MESSAGE], page: 0, size: 20, totalItems: 1, totalPages: 1});

        const page = await client().searchMessages({clientReference: 'ORDER 42/A', status: 'SENT', from: new Date('2026-12-01T00:00:00Z'), size: 20});

        const query = new URLSearchParams(requests[1].query);
        expect(query.get('clientReference')).toBe('ORDER 42/A');
        expect(query.get('status')).toBe('SENT');
        expect(query.get('from')).toBe('2026-12-01T00:00:00.000Z');
        expect(page.items).toHaveLength(1);
    });

    it('sends batches and returns per-message results', async () => {
        routes['POST /api/smsmessaging/v2/messages/batch'] = (_req, res) => json(res, 207, {
            accepted: 1,
            rejected: 1,
            results: [
                {index: 0, idempotencyKey: 'k1', httpStatus: 202, result: MESSAGE},
                {index: 1, idempotencyKey: 'k2', httpStatus: 429, problem: {status: 429, code: 'RATE_LIMIT_EXCEEDED'}},
            ],
        });

        const response = await client().sendBatch([
            {idempotencyKey: 'k1', receiverAddress: '70000001', message: 'Bonjour'},
            {idempotencyKey: 'k2', receiverAddress: '70000002', message: 'Bonjour'},
        ]);

        expect(JSON.parse(requests[1].body).messages[1]).toEqual({idempotencyKey: 'k2', receiverAddress: '70000002', message: 'Bonjour'});
        expect(response.results[1].problem?.code).toBe('RATE_LIMIT_EXCEEDED');
    });

    it('keeps the V1 token form and error type on the legacy endpoint', async () => {
        routes['POST /oauth/v1/token'] = (_req, res) => json(res, 200, {access_token: 'legacy', token_type: 'Bearer', expires_in: 3600});
        routes['POST /api/smsmessaging/v1/outbound/send'] = (_req, res) => json(res, 403, {error: 'Insufficient scope: sms:send'});

        const legacy = new LogaSmsClient({clientId: 'client-1', clientSecret: 'secret', apiKey: 'api-key-1', baseUrl, tokenUrl: `${baseUrl}/oauth/v1/token`});
        const error = await legacy.send('70000000', 'Bonjour').catch((e) => e);

        expect(new URLSearchParams(requests[0].body).get('clientId')).toBe('client-1');
        expect(requests[0].headers.authorization).toBeUndefined();
        expect(error).toBeInstanceOf(LogaSmsError);
        expect(error).not.toBeInstanceOf(LogaSmsApiError);
        expect(error.message).toBe('Insufficient scope: sms:send');
        expect(error.statusCode).toBe(403);
    });
    it('exposes the allowed priorities of the account', async () => {
        routes['GET /api/smsmessaging/v2/account'] = (_req, res) => json(res, 200, {
            clientId: 'client-1', applicationName: 'App', billing: 'PREPAID', scopes: ['account:read'],
            allowedPriorities: ['TRANSACTION', 'CAMPAIGN'],
            rateLimits: {perMinute: 60, perHour: 1000, perDay: 10000}, usage: {minute: 0, hour: 0, day: 0},
        });

        const account = await client().getAccount();

        expect(account.allowedPriorities).toEqual(['TRANSACTION', 'CAMPAIGN']);
    });

    describe('timeout', () => {
        const previous = process.env.LOGA_SMS_TIMEOUT_MS;
        afterEach(() => {
            if (previous === undefined) delete process.env.LOGA_SMS_TIMEOUT_MS;
            else process.env.LOGA_SMS_TIMEOUT_MS = previous;
        });

        it('reads LOGA_SMS_TIMEOUT_MS from the environment', async () => {
            process.env.LOGA_SMS_TIMEOUT_MS = '100';
            routes['GET /api/smsmessaging/v2/account'] = (_req, res) => setTimeout(() => json(res, 200, {}), 500);

            await expect(client().getAccount()).rejects.toBeDefined();
        });

        it('lets the option override the environment', async () => {
            process.env.LOGA_SMS_TIMEOUT_MS = '100';
            routes['GET /api/smsmessaging/v2/account'] = (_req, res) => setTimeout(() => json(res, 200, {clientId: 'client-1'}), 300);

            const account = await new LogaSmsClient({clientId: 'client-1', clientSecret: 's3cr:t', apiKey: 'api-key-1', baseUrl, timeout: 2000})
                .getAccount();

            expect(account.clientId).toBe('client-1');
        });

        it('rejects an invalid timeout', () => {
            process.env.LOGA_SMS_TIMEOUT_MS = '30s';
            expect(() => client()).toThrow(LogaSmsError);
        });
    });
});
