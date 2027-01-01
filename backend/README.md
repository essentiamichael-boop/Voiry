# Voiry API foundation

Node.js 22 Appwrite Function. Uses the Appwrite REST API via built-in fetch (no runtime npm dependencies).

## Current operations
- `GET /`: health response
- `POST vault.create`: creates the initial vault and first device after proof of possession of an Ed25519 device key
- `POST sync.push`: accepts encrypted change payloads from an authorised device (maximum 50 per request)
- `POST sync.pull`: retrieves one ordered journal page for an authorised device

## Request authentication
Headers:
- `x-voiry-timestamp`: Unix milliseconds (±5 minute acceptance window)
- `x-voiry-signature`: Base64url Ed25519 signature over UTF-8 `${timestamp}.${exactRawJsonBody}`

Public keys are SPKI DER Base64url. Client helper is `js/crypto.js`. Each invocation's Appwrite execution key is isolated with AsyncLocalStorage so concurrent function requests cannot accidentally share credentials.

## Sync pull pagination
Send `after: 0` for the first page. The response returns `next` as an offset and `hasMore`. Continue with `after: next` until `hasMore` is false. Each page contains at most 100 journal records. The journal is ordered by `created_at`; clients should persist the returned offset only after applying the full page successfully.

## Client cryptography helper
- AES-256-GCM content encryption
- HKDF-SHA-256 recovery-key wrapping
- random 256-bit recovery key
- Ed25519 device request signatures

## Not production-complete
The deployed API is a backend foundation, not a finished end-to-end encrypted sync release. Still required: client encryption integration and safe migration of existing local records; key-envelope persistence and recovery; secure device pairing, revocation and key rotation; robust replay/idempotency and atomic conflict handling; encrypted audio upload/download; complete Recently Deleted lifecycle across devices; integration with V4 local records; and Android browser/device compatibility testing. Do not enable or advertise live sync until these are implemented and tested.
