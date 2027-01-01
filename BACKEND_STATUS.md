# Voiry backend implementation status

## Appwrite foundation (verified 2027-01-01)
- Dedicated Appwrite project: Voiry (`6b32d02d001048ea466c`), Frankfurt region.
- TablesDB database `voiry_main` is ready with seven tables: vaults, devices, items, entry_parts, reminders, pairing_codes and sync_changes.
- Private audio bucket `voiry_audio` exists with file security enabled, no public bucket permissions, and a 10 MB file limit.
- Function `voiry_api` now has an active Node 22 deployment.
- Deployment: `6b36f74888b326976642`.
- Health execution succeeded: HTTP 200, response `{"ok":true,"service":"voiry-api","version":1}`.
- The archive-root entrypoint is `Voiry-main/backend/src/main.js`. Keep this in sync with future deployment packaging.

## Implemented source
- `backend/src/main.js`: health, first-vault bootstrap, signed-device authorisation, encrypted sync push and sync pull.
- `js/crypto.js`: Web Crypto AES-256-GCM content encryption, HKDF recovery-key wrapping, random recovery-key generation and Ed25519 device request signing.
- `backend/test/crypto.test.js`: crypto and signature tests.
- `backend/API.md`, `backend/README.md`: integration contract and known limitations.

## Still required before production sync
- Integrate client encryption into IndexedDB read/write paths without breaking existing local data.
- Persist and restore vault key envelopes; implement recovery question/key flow safely.
- Implement secure device pairing, device revocation and key rotation.
- Harden replay/idempotency, conflict handling, tombstones and complete sync pagination.
- Implement client-encrypted audio upload/download using `voiry_audio`.
- Implement Recently Deleted retention cleanup and verify restore/permanent-delete lifecycle.
- Connect reminder transfer only after the Remind app's separate, user-authorised integration is ready.
- Add integration tests for API operations and Android Chrome/PWA compatibility.

## Security status
The backend API foundation is deployed and its health endpoint is verified. This does not mean the full product is end-to-end encrypted or that cloud sync is connected. Existing V4 local records remain in IndexedDB and are not automatically encrypted by the standalone crypto helper. Do not enable or advertise live sync until the remaining work above is completed and tested.
