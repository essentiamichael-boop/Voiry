# Voiry backend implementation status

The V4 local-first frontend remains unchanged except for the addition of `js/crypto.js`, a standalone cryptography helper that is not yet wired into the UI or local storage.

## Implemented source
- `backend/src/main.js`: Node 22 Appwrite Function source for health, first-vault bootstrap, signed device authorisation, encrypted sync push and sync pull.
- `js/crypto.js`: Web Crypto AES-256-GCM content encryption, HKDF recovery-key wrapping, random recovery-key generation and Ed25519 device request signing.
- `backend/test/crypto.test.js`: Node tests for recovery wrapping, wrong-key rejection and device signatures.
- `backend/API.md`, `backend/README.md`: API details and known limitations.

## Validation
- Function source passes `node --check`.
- Three Node tests pass.

## Not yet deployed or connected
The Appwrite Function `voiry_api` has been created in the Voiry project, but its code deployment has not been uploaded. The function has no active deployment and therefore is not a working API endpoint yet.
- The client crypto helper is not integrated into V4's IndexedDB save/read paths.
- No key envelope is persisted to Appwrite yet.
- Pairing, revocation, key rotation, audio transfer, complete pagination, transactional conflict handling, retention cleanup and Remind transfer remain pending.
- No live Android browser/PWA tests have been performed.

Do not enable cloud sync or describe Voiry as end-to-end encrypted until the remaining work is implemented and tested.
