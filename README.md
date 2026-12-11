# Loga SMS Node.js SDK

<p align="left">
  <a href="https://www.npmjs.com/package/@loga-engineering/sms-sdk"><img src="https://img.shields.io/npm/v/@loga-engineering/sms-sdk" alt="npm version"></a>
  <a href="https://github.com/loga-engineering/loga-sms-nodejs-sdk/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/language-TypeScript-3178C6" alt="TypeScript"></a>
</p>

**Official Node.js/TypeScript SDK for the Loga SMS Core Middleware API** — send and track SMS messages programmatically.

## Features

- **API V2**: `sendMessage`, `sendBatch` (up to 100 messages), `getMessage`, `searchMessages`, `getAccount`
- **Typed errors**: `LogaSmsApiError` exposes the RFC 9457 fields (`code`, `detail`, `traceId`, `errors`, `retryAfter`)
- **Signed webhooks**: `verifyWebhookSignature()` and `parseWebhookEvent()`
- OAuth 2.0 token endpoint `/oauth/v2/token` with `client_secret_basic`
- SMS sending with `QUEUED`, `INSTANT`, `TRANSACTION`, `CAMPAIGN` priorities
- Delivery status checking by `externalRefNo` or `idempotencyKey`
- OAuth2 client credentials authentication with automatic token refresh + 401 retry
- Idempotency-Key support (header-based, Stripe convention) — auto-generated if not provided
- Full TypeScript support with type declarations
- Environment variable or constructor configuration
- Configurable HTTP timeout
- Promise-based API (async/await)
- Node.js 18+ compatible

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [Usage](#usage)
- [API V2](#api-v2)
- [Webhooks](#webhooks)
- [Versioning and support](#versioning-and-support)
- [Migrating from 1.x](#migrating-from-1x)
- [API Reference](#api-reference)
- [Examples](#examples)
- [Contributing](#contributing)
- [License](#license)

## Installation

```bash
npm install @loga-engineering/sms-sdk
```

## Quick Start

```typescript
import { LogaSmsClient } from '@loga-engineering/sms-sdk';

const client = new LogaSmsClient();
const response = await client.send('+22370000000', 'Hello from Node.js!');
console.log('Sent:', response.externalRefNo);

// Check delivery status
const status = await client.checkStatus(response.externalRefNo);
console.log('Status:', status.status);
```

## Configuration

Configure via **environment variables** or pass options to the **constructor**.

| Environment Variable | Constructor Option | Required | Default |
|---|---|---|---|
| `LOGA_SMS_CLIENT_ID` | `clientId` | For OAuth | — |
| `LOGA_SMS_CLIENT_SECRET` | `clientSecret` | For OAuth | — |
| `LOGA_SMS_API_KEY` | `apiKey` | Yes | — |
| `LOGA_SMS_BASE_URL` | `baseUrl` | No | `https://api.sms.loga-apps.com` |
| `LOGA_SMS_TOKEN_URL` | `tokenUrl` | No | `{baseUrl}/oauth/v2/token` |
| `LOGA_SMS_DEFAULT_SENDER_NAME` | `defaultSenderName` | No | — |
| `LOGA_SMS_DEFAULT_CALLBACK_URL` | `defaultCallbackUrl` | No | — |
| `LOGA_SMS_TIMEOUT_MS` | `timeout` (ms) | No | `30000` |
| `LOGA_SMS_MAX_RETRIES` | `maxRetries` | No | `2` |

## Usage

### Creating a Client

```typescript
import { LogaSmsClient } from '@loga-engineering/sms-sdk';

// Using environment variables
const client = new LogaSmsClient();

// Using options (overrides environment variables)
const client = new LogaSmsClient({
  clientId: 'your-client-id',
  clientSecret: 'your-client-secret',
  apiKey: 'your-api-key',
  baseUrl: 'https://api.sms.loga-apps.com',
  defaultSenderName: 'MyApp',
  defaultCallbackUrl: 'https://myapp.com/webhook/sms-status',
  timeout: 15_000,
});
```

### Sending SMS

```typescript
import { LogaSmsClient, SmsPriority } from '@loga-engineering/sms-sdk';

const client = new LogaSmsClient();

// Simple send (QUEUED priority, defaults)
const result = await client.send('+22370000000', 'Hello World!');

// With all options
const result = await client.send('+22370000000', 'Hello World!', {
  senderName: 'MyApp',
  priority: SmsPriority.INSTANT,
  callbackUrl: 'https://myapp.com/webhook/sms-status',
  idempotencyKey: 'my-unique-key-123',
});
```

### Checking Status

```typescript
// By external reference number
const status = await client.checkStatus('EXT-REF-12345');
console.log(status.status); // e.g. "SENT"
console.log(status.receiverAddress);
console.log(status.createdAt);

// By idempotency key
const status = await client.checkStatus({ idempotencyKey: 'my-idempotency-key-456' });
console.log(status.status);

// By either (options object)
const status = await client.checkStatus({ externalRefNo: 'EXT-REF-12345' });
```

### Error Handling

```typescript
import { LogaSmsClient, LogaSmsError } from '@loga-engineering/sms-sdk';

try {
  const result = await client.send('+22370000000', 'Hello!');
} catch (error) {
  if (error instanceof LogaSmsError) {
    console.error('API Error:', error.statusCode, error.message);
  } else {
    console.error('Unexpected error:', error);
  }
}
```

## API V2

```typescript
import { LogaSmsApiError, LogaSmsClient, SmsPriority } from '@loga-engineering/sms-sdk';

const client = new LogaSmsClient();

const message = await client.sendMessage(
  {
    receiverAddress: '+22370000000',
    message: 'Votre code est 482913',
    priority: SmsPriority.INSTANT,
    clientReference: 'ORDER-2026-00042',
    metadata: { orderId: '42' },
    callbackUrl: 'https://api.example.com/webhooks/sms',
  },
  { idempotencyKey: '6f1d7c8e-5b0a-4d2f-9a51-3c4b2e1f0a99' }, // generated when omitted
);
message.messageId; // same value as the V1 externalRefNo
message.replayed;  // true when the Idempotency-Key was already used with the same payload

const current = await client.getMessage(message.messageId);
const page = await client.searchMessages({ clientReference: 'ORDER-2026-00042', status: 'SENT', size: 50 });
const account = await client.getAccount(); // scopes, allowedPriorities, rate limits (-1 = unlimited) and usage

const batch = await client.sendBatch([
  { idempotencyKey: 'camp-12-0001', receiverAddress: '70000001', message: 'Les soldes commencent demain.' },
  { idempotencyKey: 'camp-12-0002', receiverAddress: '70000002', message: 'Les soldes commencent demain.' },
]);
batch.results.filter((item) => item.problem).forEach((item) => console.warn(item.idempotencyKey, item.problem?.code));
```

### V2 errors

```typescript
try {
  await client.sendMessage(request, { idempotencyKey });
} catch (error) {
  if (error instanceof LogaSmsApiError) {
    if (error.code === 'INSUFFICIENT_BALANCE') console.warn('Rejected message', error.problem.messageId);
    if (error.retryable) console.warn(`Retry in ${error.retryAfter ?? 1}s with the same Idempotency-Key`);
    console.error(error.code, error.detail, error.traceId, error.errors);
  }
}
```

| V2 method | Endpoint | Scope |
|---|---|---|
| `sendMessage(request, { idempotencyKey? })` | `POST /api/smsmessaging/v2/messages` | `sms:send` |
| `sendBatch(messages)` | `POST /api/smsmessaging/v2/messages/batch` | `sms:send` |
| `getMessage(messageId)` | `GET /api/smsmessaging/v2/messages/{messageId}` | `sms:read` |
| `searchMessages(search)` | `GET /api/smsmessaging/v2/messages` | `sms:read` |
| `getAccount()` | `GET /api/smsmessaging/v2/account` | `account:read` |

## Webhooks

Messages sent with V2 notify their `callbackUrl` with a signed event. Verify the signature on the **raw** body:

```typescript
import express from 'express';
import { parseWebhookEvent, verifyWebhookSignature } from '@loga-engineering/sms-sdk';

app.post('/webhooks/sms', express.raw({ type: 'application/json' }), (req, res) => {
  if (!verifyWebhookSignature(req.body, req.headers, process.env.LOGA_SMS_API_KEY!)) {
    return res.sendStatus(401);
  }
  const event = parseWebhookEvent(req.body);
  // deduplicate on event.eventId, then handle event.eventType / event.data
  res.sendStatus(200);
});
```

The signature is `v1=` + hex(HMAC-SHA256(key = your API key, message = `Loga-Timestamp + "." + rawBody`)). Events older than 5 minutes are rejected (`toleranceSeconds` option). Answer `410 Gone` to stop retries for an event.

## Versioning and support

| SDK line | API V1 | API V2 | Branch | Status |
|---|---|---|---|---|
| 2.x | Yes, unchanged | Yes | `main`, `2.x` | Active |
| 1.x | Yes | No | `1.x` | Maintenance (bug and security fixes) |

The SDK follows [Semantic Versioning](https://semver.org/). See [VERSIONING.md](VERSIONING.md) for the
branch model, support periods, deprecation policy and release process.

## Migrating from 1.x

- `send()` and `checkStatus()` are unchanged.
- The default token URL is now `{baseUrl}/oauth/v2/token` (credentials sent with HTTP Basic). Set `tokenUrl` to a URL ending with `/oauth/v1/token` to keep the 1.x behaviour.
- `LogaSmsApiError` extends `LogaSmsError` and is thrown for V2 problem responses; existing `instanceof LogaSmsError` checks keep working.

## API Reference

### LogaSmsClient

| Method | Parameters | Description |
|---|---|---|
| `send()` | `to: string, message: string, options?: SendOptions` | Send an SMS with optional priority, sender name, callback URL, and idempotency key |
| `checkStatus()` | `externalRefNo: string` | Check status by external reference number |
| `checkStatus()` | `options: { externalRefNo?: string, idempotencyKey?: string }` | Check status by either reference or idempotency key |

### Types

| Type / Interface | Description |
|---|---|
| `LogaSmsClient` | Main SDK client |
| `LogaSmsClientOptions` | Constructor options (all fields optional) |
| `SendOptions` | `{ priority?, senderName?, callbackUrl?, idempotencyKey? }` |
| `SmsPriority` | Enum: `QUEUED`, `INSTANT`, `TRANSACTION`, `CAMPAIGN` |
| `SMSSendResponse` | `{ externalRefNo, status, message }` |
| `SmsStatusResponse` | `{ externalRefNo, status, receiverAddress, createdAt, updatedAt, message }` |
| `LogaSmsError` | Typed error with `statusCode` and `message` |
| `LogaSmsApiError` | V2 error with `code`, `detail`, `traceId`, `errors`, `retryAfter`, `retryable` |
| `Message`, `SentMessage`, `MessagePage`, `BatchSendResponse`, `Account`, `WebhookEvent` | V2 resources |

## Examples

See the [Express app example](./examples/express-app/) for a full REST integration with multiple send modes and status checking.
