# Changelog

## [2.0.0] - Unreleased

### Added

- Automatic retries (default 2) with exponential backoff and jitter: connection refused or unreachable is always retried; HTTP 502/503/504, timeouts and resets only for requests safe to replay (GET, token, send with an Idempotency-Key, keyed batch). `Retry-After` is honoured up to 10 s; `maxRetries` option and `LOGA_SMS_MAX_RETRIES` (0 disables)
- `LOGA_SMS_TIMEOUT_MS` environment variable for the request timeout
- `Account.allowedPriorities`
- API V2: `sendMessage`, `sendBatch`, `getMessage`, `searchMessages`, `getAccount`
- `LogaSmsApiError` with the RFC 9457 problem fields and `Retry-After`
- `verifyWebhookSignature`, `signWebhookPayload` and `parseWebhookEvent` for signed V2 webhooks
- OAuth 2.0 `/oauth/v2/token` support with `client_secret_basic`, `tokenUrl` option and `LOGA_SMS_TOKEN_URL`
- Jest test suite

### Changed

- **BREAKING** Default token URL is now `/oauth/v2/token`; a URL ending with `/oauth/v1/token` keeps the legacy form parameters
- The Authorization header is set per request instead of on the shared Axios instance, and concurrent token refreshes are coalesced
- Errors raised by the retry after a `401` are normalised like any other error

## [1.0.0] - 2026-06-30

### Added

- Initial release
- OAuth2 client credentials authentication with automatic token refresh
- SMS sending with Instant, Transaction, Campaign, Queued priorities
- Delivery status checking
- Idempotency-Key header support
- Full TypeScript type declarations
- Environment variable and constructor configuration
- Automatic 401 retry with token refresh
