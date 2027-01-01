# Voiry backend implementation status

## Verified Appwrite foundation and API hardening (2027-01-01)
- Dedicated Appwrite project: Voiry (`6b32d02d001048ea466c`), Frankfurt region. Remind's separate Appwrite project remains untouched.
- TablesDB database `voiry_main` contains the seven existing tables: vaults, devices, items, entry_parts, reminders, pairing_codes and sync_changes.
- Private audio bucket `voiry_audio` exists with file security enabled, no public bucket permissions, and a 10 MB file limit.
- Function `voiry_api` is active on Node 22.
- Latest deployed API hardening deployment: `6b36fde1e54528852aac` (ready).
- API health request against the new deployment completed HTTP 200 with `{"ok":true,"service":"voiry-api","version":1}`.
- An unsigned `sync.pull` request was rejected with HTTP 401. A signed `vault.create` end-to-end attempt through the Appwrite execution test interface returned HTTP 500; that interface did not expose the custom signature headers in its recorded request, so a real signed client request is still required to verify database writes.
- Per-invocation Appwrite execution credentials are now isolated using AsyncLocalStorage; this avoids a shared module-level credential being overwritten by concurrent requests.
- Sync pull now returns ordered pages of up to 100 journal records, with an offset cursor and `hasMore` flag. The client must persist the returned offset only after applying a page successfully.
- API contract and README were updated to document the current behaviour and limitations.

## Implemented source
- `backend/src/main.js`: health, first-vault bootstrap, signed-device authorisation, encrypted sync push and paginated sync pull.
- `js/crypto.js`: Web Crypto AES-256-GCM content encryption, HKDF recovery-key wrapping, random recovery-key generation and Ed25519 device request signing.
- `backend/test/crypto.test.js`: crypto and signature tests.
- `backend/API.md`, `backend/README.md`: current API contract and explicit limitations.

## Still required before production sync
- Integrate client encryption into IndexedDB read/write paths without breaking existing local data.
- Persist and restore vault key envelopes; implement secure recovery and offline recovery-key flow.
- Implement secure device pairing, approval, revocation and key rotation.
- Harden replay/idempotency, atomic conflict handling, tombstones and multi-page sync integration in the client.
- Implement client-encrypted audio upload/download using `voiry_audio`.
- Implement Recently Deleted retention cleanup and verify restore/permanent-delete lifecycle across devices.
- Connect reminder transfer only after the Remind app's separate, user-authorised integration is ready.
- Add end-to-end API tests and Android Chrome/PWA compatibility testing.

## Security status
The API health endpoint and unsigned-request rejection are verified. Signed database writes and a complete sync round trip are not yet verified. This does not mean full end-to-end encryption or cloud sync is available. Existing V4 local records remain in IndexedDB in plaintext because the crypto helper is not yet integrated with the store. Do not upload existing local records or enable/advertise live sync until client encryption, migration, recovery, pairing, audio and sync have all been implemented and tested.
