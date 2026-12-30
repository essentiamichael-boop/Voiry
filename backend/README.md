# Voiry API foundation

Node.js 22 Appwrite Function. Uses the Appwrite REST API via built-in fetch (no runtime npm dependencies).

## Current operations
- `GET /`: health response
- `POST vault.create`: creates the initial vault and first device after proof of possession of an Ed25519 device key
- `POST sync.push`: accepts encrypted change payloads from an authorised device (maximum 50 per request)
- `POST sync.pull`: retrieves the latest journal page for an authorised device

## Request authentication
Headers:
- `x-voiry-timestamp`: Unix milliseconds (±5 minute acceptance window)
- `x-voiry-signature`: Base64url Ed25519 signature over UTF-8 `${timestamp}.${exactRawJsonBody}`

Public keys are SPKI DER Base64url. Client helper is `js/crypto.js`.

## Client cryptography helper
- AES-256-GCM content encryption
- HKDF-SHA-256 recovery-key wrapping
- random 256-bit recovery key
- Ed25519 device request signatures

## Not production-complete
This is a tested foundation, not a finished secure sync release. Still required: full key-envelope persistence and pairing, device revocation and rotation, replay/idempotency hardening, atomic conflict handling, complete pagination, audio upload/download, Recently Deleted lifecycle, integration with V4 local records, and Android browser/device compatibility testing. Do not enable live sync until these are completed and tested.
