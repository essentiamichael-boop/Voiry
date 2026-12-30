# Voiry (first build)
Run: `python3 -m http.server 8000` in this folder, then open http://localhost:8000. Phones need HTTPS for the microphone.

## 0.3 changes
PIN change no longer breaks recovery. Save persists and keeps recording. Delete commands ask first. On-screen Save/Undo/Redo. Interrupted entries are labelled, typed drafts kept, audio URLs released, lists load 30 at a time, reminder send adapter (API.md), 512 icon cached, show/hide recovery answer, Escape closes dialogs.
If you changed your PIN in 0.2, set your recovery question again in Settings.

## 0.2 changes
Full voice command set with undo/redo, interrupted-recording recovery, wider reminder phrases and cancel, change/turn off PIN, safer saving and updates. Stylesheets unchanged.

## Still to do (upgrade specification)
- Repositories, api-client, other service interfaces and mock adapters; app.js split
- Device pairing, sync outbox, conflicts, Remind transfer and history
- Encryption and server-side PIN/recovery checks
- Database migrations and validation, large-list loading
- Screenshots comparison, accessibility audit, device test matrix

Also open from the completion brief: save/discard/stay prompts, search highlighting, deleted dates, mock send states, full dialog focus trapping, install guidance.

## Limits for the backend
- PIN and recovery hashes are local; content is NOT encrypted. Move verification and rate limits server-side.
- Live text uses the browser's speech service, which may send audio to the browser vendor. It may not work alongside recording on some Android phones. Test early.
- Reminder detection is a simple English placeholder (English; vague times ask for clarification).

## 0.4 changes
- Preserved the V3 visual system and screen layout; no CSS, design tokens, HTML shell, or app artwork changed.
- Fixed stable recording-part IDs so Save followed by Done updates the same entry instead of creating duplicates.
- Today’s diary now continues the newest entry rather than accidentally selecting the oldest.
- Confirmation dialogs now resolve safely when dismissed with Escape and keep keyboard focus inside the dialog.
- Delete last paragraph now removes a complete final paragraph (paragraphs separated by a blank line).
- Search results highlight matching text; Recently Deleted shows deletion date and remaining retention days.
- Updated the service-worker cache version so installed PWAs can receive V4 assets.

V4 remains a frontend/local-storage build. Cloud sync, encryption, real Remind connection, device pairing, and live-device certification are not included yet.
