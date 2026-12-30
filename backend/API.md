# Integration contract (draft) — Voiry V4
Live adapter point: `connect(fn)` in js/services/reminders-service.js.
Request: `{idempotencyKey, task, date: "YYYY-MM-DD", time: "HH:MM", timezone}`. Response: `{receiptId}` only after Remind confirms; throw on failure.
No mock adapter is installed, so nothing is ever shown as sent.
Not yet defined: diary, notes, audio, access, sync, pairing, transcription. Local storage is js/store.js.


## Backend v1 extension
See the root README for signed request headers and supported operations. Full pairing/audio/reminder endpoints are not implemented yet.
