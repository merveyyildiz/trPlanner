# ADR 0024 — Travel documents are stored on the device only

Status: **Accepted** (2026-12-14, approved by the user together with the 9b plan)
Refines: [Phase 9 spec](../phases/09-expenses-documents.md) (9b). Changes its exit criteria; see Consequences.

## Context

Phase 9b keeps travel documents (tickets, bookings, visas, insurance) available offline. The phase
spec assumed S3-compatible object storage with presigned URLs, an upload/download queue and an
"offline pin". The repo has no object storage, and the user decided on 2026-12-14:

- **Storage: on the device only.** Files never leave the phone.
- **Types and size: PDF + JPEG / PNG / HEIC, 10 MB per file.**
- **Offline: pin-based** in the spec. With device-only storage every document is already offline,
  so there is nothing to pin.
- **Placement:** a new Belgeler tab. **Logout keeps documents.** **Android backup is off.**
  **Dependencies approved.**

## Decision

1. A document is a file in the app's private document directory plus one row in a **local-only**
   SQLite table `documents`. The row is not in the sync registry: no `version`, `server_seq`,
   outbox entry, API route or Postgres table. This avoids a synced row that points at a file
   another device does not have.
2. The file is copied into the app directory when added (never referenced in place), under a
   generated name `<uuidv7>.<ext>`. The user's original name is kept as display text only.
3. Allowed types are decided by MIME type **and** a magic-byte check of the first bytes
   (`%PDF-`, JPEG, PNG, HEIC `ftyp`). Anything else is rejected with a clear message. Limit 10 MB
   per file, and a per-trip cap of 50 MB (counted from the table), both enforced before copying.
4. A document can be linked to one itinerary item (incl. transport legs), one stay, or the trip
   itself. Deleting the target hides its documents and deletes their files in the same local
   transaction flow (documents are not restorable; the delete dialog names the count, as for
   expenses). Deleting a trip removes all its documents and files.
   A record deleted **on this phone** removes its documents (the dialog named them and offered to keep
   them). A record or trip deleted **by a pull** (another device) cannot have warned about files only
   this phone has, so a deleted item/stay turns its documents into trip documents; only a deleted
   **trip** removes its documents.
5. Viewing: images in-app; PDFs through the system viewer (share/open intent), so no PDF
   rendering dependency is needed. Documents are never uploaded or parsed (no OCR, no AI).
6. Files live outside the SQLite file. The row is written after the file copy succeeds. A sweep (startup
   and after data changes) removes files without a row and finishes deletes; a row whose file is
   missing is **kept** and shown as "Dosya bulunamadı" instead of being dropped silently.

## Options considered

| Option                         | Why not chosen                                                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| S3-compatible + presigned URLs | The spec's path. Needs a new paid service, keys, quota and an upload queue. User chose device-only.                                      |
| Sync metadata, files local     | Other devices would show rows whose file is missing; needs a "not on this device" state. Rejected for 9b; can be added with a later ADR. |
| In-app PDF renderer            | Adds a native dependency and a build step for little gain; the system viewer works offline and handles every PDF.                        |

## Consequences

- **Losing or resetting the phone loses the documents.** The UI says so once, in the empty state
  and in the add flow (`Belgeler yalnızca bu telefonda saklanır`). No backup, no second device.
- Phase 9 exit criteria change: "viewable in airplane mode once pinned" becomes "viewable in
  airplane mode"; "upload interrupted resumes" and "presigned URLs scoped + short-lived" are
  **not applicable** (no upload, no server). Replaced by: interrupted copy leaves no orphan,
  type/size/quota rejections, cascade cleanup.
- `AGENTS.md` rule 7 (users see only their own data) holds trivially; documents are in the
  app-private directory, kept out of Android's cloud backup (`allowBackup: false` in the Expo config). **iOS is different:**
  the app's Documents folder is part of iCloud/iTunes device backups, which `expo-file-system` cannot
  exclude (that needs a native module). Android 12+ device-to-device transfer also needs
  `dataExtractionRules`, which are not set. Documents never reach trPlanner servers either way and are not exposed to other apps except through an explicit share/open action.
- **Signing in with a different account** on the same phone already wipes the previous account's
  local data (`ensureDatabaseOwner`); documents are part of that wipe and their files are swept.
- Logging out keeps the documents (decided by the user). A different account signing in on the
  same phone must not see them: rows are filtered by trip, and trips by the signed-in user.
- New dependencies (approved): `expo-document-picker`, `expo-file-system` (SDK 58 API),
  `expo-sharing` (open PDF in the system viewer). Images use the built-in `Image`.
