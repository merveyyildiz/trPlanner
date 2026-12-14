# Phase 9b — Travel documents: plan

> **Status: APPROVED by the user (2026-12-14).** Decisions: device-only storage, PDF + JPEG/PNG/HEIC,
> 10 MB per file, a **new Belgeler tab**, documents stay on the phone at logout, Android
> `allowBackup: false`, and the three dependencies below. Recorded in
> [ADR 0024](../decisions/0024-documents-device-only.md) (Accepted). Scope source:
> [09-expenses-documents.md](09-expenses-documents.md) "In scope (9b)", **reduced** by those
> decisions (no server, no upload queue, no presigned URLs, no pinning).

## What you'll have at the end

- Each trip has a **Belgeler tab**. You add a document from the phone's files or photo library,
  give it a name, and optionally link it to a flight/activity, a stay, or just the trip.
- Documents open **without any connection**: images inside the app, PDFs in the phone's own PDF
  viewer.
- From a flight, stay or activity sheet there is a **Belgeler** section (like Harcamalar) to add
  and open the documents linked to it.
- The app refuses files that are not PDF/JPEG/PNG/HEIC, files over 10 MB, and adding past 50 MB
  per trip, each with a plain message.
- Deleting a record or a trip removes its documents and their files; the delete dialog says how
  many.
- **Documents live only on this phone.** If the phone is lost or the app data is cleared, they
  are gone. The app says this where you add documents.

## Not in 9b

Syncing documents or their metadata between devices, any backup, receipt OCR or any AI parsing,
sharing documents with other people, an in-app PDF renderer, editing or annotating files, a
document viewer for other types (Word, etc.), a Belgeler block on the overview.

## Differences from the Phase 9 spec

| Spec                                     | 9b                                                          |
| ---------------------------------------- | ----------------------------------------------------------- |
| S3-compatible storage, presigned         | none; files stay in the app directory                       |
| Upload/download queue with retry         | none; copying a file is one local step, with orphan cleanup |
| Offline pinning, quota handling          | not needed (always offline); per-trip 50 MB cap instead     |
| Exit: presigned URLs scoped, short-lived | not applicable                                              |
| Exit: interrupted upload resumes         | replaced by: interrupted copy leaves no orphan file or row  |

## Data model (SQLite V9, local only)

`documents`: `id` (UUIDv7), `trip_id` (FK, NOT NULL), `item_id` (nullable), `stay_id` (nullable),
`display_name` (1-200), `file_name` (generated `<id>.<ext>`), `mime_type` (CHECK in the allowed
list), `size_bytes` (CHECK 1..10 MB), `created_at`, `deleted_at`. At most one of `item_id` /
`stay_id` (CHECK). Indexes on every FK. No `version`, `server_seq`, outbox, API route or Postgres
table: `packages/shared` and `apps/api` do not change.

## Steps

1. **architect** — finish ADR 0024 once approved (accepted), add a Document section to the
   `travel-domain` skill, update STATUS.
2. **product-ux** — `docs/design/screens/documents.md`: the **Belgeler tab** (a new tab after
   Harcamalar), add flow, viewer, empty/error states, copy, a11y, and the sheet sections.
3. **mobile-engineer, data layer** — SQLite V9 migration; `features/documents`: pure
   `document-rules.ts` (type sniffing by magic bytes, size/quota checks, name sanitising),
   repository, `addDocument` (copy file → insert row; on failure remove the file), `renameDocument`,
   `relinkDocument`, `deleteDocument`, cascades from item/stay/trip delete (same patterns as
   expenses/notes), startup orphan sweep, hooks.
4. **mobile-engineer, UI** — Belgeler list and add flow, image viewer, PDF open via the system
   viewer, `DocumentsSection` in item/transport/stay sheets, delete dialogs with counts, states.
5. **qa-engineer** — tests: type/size/quota matrix, magic-byte spoofing (a `.pdf` that is not a
   PDF), interrupted copy cleanup, cascades, orphan sweep, component tests; web journey 7 where
   the browser allows (file picking on web is limited; the native half is a manual device check).
6. **reviewer**.

## Dependencies (approved 2026-12-14; installed in step 3)

| Package                | Why                                            | Replaces           |
| ---------------------- | ---------------------------------------------- | ------------------ |
| `expo-document-picker` | choose a PDF/image from the phone's files      | nothing in the app |
| `expo-file-system`     | copy into the app directory, read size, delete | nothing in the app |
| `expo-sharing`         | open a PDF in the system viewer                | an in-app renderer |

All three are Expo SDK 58 modules (no extra native setup beyond a dev build, which the project
already uses). Photos come through the document picker (it can pick images), so no
`expo-image-picker` and no camera/photo permission.

## Decisions (answered 2026-12-14)

1. **Placement:** a new **Belgeler** tab (not a card on the overview).
2. **Logout:** documents stay on the phone.
3. **Android backup:** `allowBackup: false`, so documents are never copied to Google.
4. **Dependencies:** `expo-document-picker`, `expo-file-system`, `expo-sharing` approved.

## Exit criteria (9b, adjusted)

- [ ] A document added on the phone opens in airplane mode (image in-app, PDF in the system viewer).
- [ ] Wrong type, spoofed extension, over 10 MB and over-quota files are rejected with messages.
- [ ] A crash or error between "file copied" and "row written" leaves no orphan after restart.
- [ ] Deleting an item, stay or trip removes its documents and files; dialogs show the count.
- [ ] Documents are never uploaded, logged, or readable by other apps.
- [ ] `pnpm check` passes; reviewer APPROVE; STATUS updated.
