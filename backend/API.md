# Voiry API contract (current backend foundation)

## Authentication
Every data operation is signed by an Ed25519 device key. Headers:
- `x-voiry-timestamp`: Unix milliseconds, within five minutes of server time.
- `x-voiry-signature`: Base64url signature over the exact UTF-8 string `${timestamp}.${raw JSON body}`.

The public key is SPKI DER, Base64url encoded. Use `js/crypto.js` to create identities and sign requests. Do not parse and re-stringify the request body after signing.

## Operations
- `GET /` — health check only.
- `POST { "action": "vault.create", "vaultId", "deviceId", "deviceLabel", "platform", "publicKey" }` — creates a vault and its first active device after verifying the request signature with the supplied public key.
- `POST { "action": "sync.push", "vaultId", "deviceId", "changes": [...] }` — submits 1–50 encrypted changes. Supported entity types: `item`, `entry_part`, `reminder`; operations: `upsert`, `delete`. Upserts require ciphertext, nonce and cryptoVersion. The server never decrypts payloads.
- `POST { "action": "sync.pull", "vaultId", "deviceId", "after": 0 }` — returns up to 100 journal records. `after` is the page offset, not a timestamp. Response includes `next` and `hasMore`; persist `next` only after successfully applying the page.

## Current limitations
Device pairing/approval, device revocation, recovery-envelope retrieval/rotation, encrypted audio storage, and cross-device Recently Deleted are not implemented. The current API must not be presented as a production-ready sync service. Client-side encryption is not yet wired into the existing IndexedDB store, so current V4 local records are still stored locally in plaintext. Do not upload those records to the cloud.
