# Chunked upload, the upload-in-progress guard, and the 2-minute video cap — design

**Date:** 2026-12-22
**Status:** **Implemented** (server + web + specs) — see `briefing.md` §16 for the deployment record
**Decision:** Option A — our own chunked upload inside the app (`chunked-upload-plan-2026-12-22.md` §2)
**Settings and wording (owner, 2026-12-22):** all settled — `chunked-upload-plan-2026-12-22.md` §4
**Related:** `briefing.md` §4 (video, upload), §7 (measured 100 MB ceiling, 1.8 MB/s), §9 test 5, §12 item 4
(guard, chunking), §16 "Chunked upload (item 2) — decision recorded 2026-12-22".

---

## 1. In plain words

Today a file goes up in one request. Through the tunnel Cloudflare refuses anything over 100 MB, and a two-minute
clip is ~135 MB at 1080p or ~375 MB at 4K — so without a change every family member is capped at roughly a
minute, below the two minutes Tinybeans allows. This design sends a big file in 8 MiB pieces: the server remembers
how much it has, so when a connection drops or the phone locks, the upload carries on from where it stopped
instead of starting again.

Two smaller things come with it, as one piece of work: while an upload is in flight the page warns before closing
(and says it is paused, not lost), and a video longer than 2 minutes is refused when it is picked, with a message
naming the fix (trim it in Photos → Edit → drag the handles).

## 2. Scope

**In scope**
- A resumable, chunked upload path for the web client, used for files larger than 8 MiB.
- Server-side upload sessions with resume by content (same file picked again → continues).
- Progress in the existing upload panel; retry with backoff; continuing after the phone locks and wakes.
- The upload-in-progress guard: wording + `beforeunload`.
- The 2-minute video cap, enforced in the browser when a file is picked.
- A 500 MB per-file backstop, enforced by the server.
- A small preview image (thumbnail) made in the browser when a file is picked, kept with the half-finished upload and
  shown in the paused reminder (§5.5).

**Out of scope**
- Native/mobile app upload paths and the Tinybeans importer (a separate repo).
- Shared links — not touched by this work. The owner decided (2026-12-22) that only people with accounts view
  anything and that shared links are to be hidden/removed; that is its own item.
- Google Takeout import (`google-takeout-uploader.ts` keeps its own single-request path).
- Server-side duration enforcement — decided 2026-12-22: browser only (the browser refuses before anything is sent).
- Browser-side trimming (decided against 2026-12-04: detect, don't trim).
- Any database migration (none is needed).

## 3. How an upload works today (what is reused)

Web: album "Add" → `uploadPhotosToAlbum` → `openFileUploadDialog` → `fileUploadHandler` → `fileUploader`
(`web/src/lib/utils/file-uploader.ts`): sha1 in a worker → `checkBulkUpload` duplicate check → one XHR multipart
POST to `/api/assets` → `addAssetsToAlbumsMutation` → the upload review list. Progress lives in `uploadAssetsStore`
(`web/src/lib/stores/upload.ts`); the floating panel is `web/src/routes/UploadPanel.svelte`.

Server: `POST /api/assets` → `AssetUploadInterceptor` (checksum duplicate check) → `FileUploadInterceptor`
(streams the file to `<media>/upload/<userId>/<xx>/<yy>/<uuid><ext>`, sha1 while streaming, Exiv2 / checksum guard
`server/src/gallery/utils/upload-guard.ts`) → `AssetMediaService.uploadAsset(auth, dto, file)` — quota, asset row,
exif, `moveUploadToBackend`, `AssetExtractMetadata` job.

The chunked path **ends by calling the same `uploadAsset`** with a finished file on disk, so everything downstream
— duplicate detection, quota, metadata extraction, thumbnails, video transcode, the storage template, the S3 write
backend — behaves exactly as for a normal upload.

## 4. Server design

### 4.1 Endpoints (new gallery controller, `@Controller('uploads')`)

| Method & path | Purpose |
|---|---|
| `POST /api/uploads` | Start — or resume — an upload; returns the session id, piece size, bytes already received |
| `GET /api/uploads/:id` | How many bytes the server has (used after a reload or a dropped connection) |
| `PUT /api/uploads/:id/data?offset=N` | Send one piece: the raw bytes of the file from `offset` |
| `POST /api/uploads/:id/complete` | Finish: verify, then create the memory through the existing upload path |
| `DELETE /api/uploads/:id` | Cancel an upload (discard the part-file and preview) |
| `GET /api/uploads` | List the signed-in user's unfinished uploads — the paused reminder (§5.5) |

All routes require sign-in with upload permission (`@Authenticated({ permission: Permission.AssetUpload })`), and
a session belongs to the user who started it — anyone else gets 404. New DTOs are zod `createZodDto` like
`gallery/dtos/note.dto.ts`; `@Endpoint` + `HistoryBuilder().added('v2').beta('v2')` so the OpenAPI spec and the SDK
regenerate the normal way.

### 4.2 Start — `POST /api/uploads`

Request (JSON):
```
{
  filename, size,                       // original file name and exact byte length
  fileCreatedAt, fileModifiedAt,        // ISO datetimes (as the single upload sends today)
  checksum,                             // sha1 of the whole file, hex — the browser already computes it
  duration?,                            // milliseconds, for videos (measured for the 2-minute check)
  albumId?,                             // where it is going — so the paused reminder can name the album
  thumbnail?,                           // small JPEG data URL made at pick time (§5.2, §5.5)
  isFavorite?, visibility?, metadata?   // optional, as today
}
```
Response: `{ sessionId, chunkSize, receivedBytes, size }`

Rules:
- **Idempotent by (user, checksum).** If an unfinished session exists for the same user and the same file checksum,
  the server returns **that** session with `receivedBytes` — which is how picking the same file again resumes. A
  new session is created only when none exists.
- Size above **500 MB** → 413. Size 0 → 400. Unsupported file type (the same `mimeTypes.isAsset` / `canUploadFile`
  rule as today) → 400.
- **Quota checked early** with the existing `requireQuota` rule, so a full account fails before any transfer.
- **The preview is optional and best-effort:** a small image only (cap ~100 KB); an oversized or malformed one is
  ignored, never a reason to fail an upload. Stored as `<sessionId>.thumb.jpg` beside the record.

### 4.3 Send a piece — `PUT /api/uploads/:id/data?offset=N`

Raw body (`application/octet-stream`), the bytes `file.slice(offset, offset + chunkSize)`. Response JSON:
`{ receivedBytes }`.

| `offset` vs. bytes the server has | Behaviour |
|---|---|
| equal | append the bytes, `receivedBytes += length` |
| less than it (a retry after a lost reply) | **200 with the current `receivedBytes`** — nothing written; the browser resyncs |
| greater than it | **409 `{ receivedBytes }`** — the browser asks for the offset and continues from there |
| piece longer than `chunkSize` (+ small slack) | 413, nothing written |
| body ending past `size` | 400, nothing written |
| `size` already reached | 409 `{ receivedBytes: size }` (the browser should call complete) |

Writing is a plain append to the part-file (`<session>.part`), so a piece is on disk before the response is sent.

### 4.4 Finish — `POST /api/uploads/:id/complete`

1. Require `receivedBytes === size`, else 400 `{ receivedBytes }`.
2. sha1 the assembled file and compare with the session's checksum → mismatch: 400 "Checksum mismatch", session
   discarded. An Exiv2 metadata blob is rejected with the existing `upload-guard` rule.
3. Move the part-file to the ordinary upload location (`<media>/upload/<userId>/<xx>/<yy>/<uuid><ext>`, the uuid
   chosen when the session started).
4. Call **`AssetMediaService.uploadAsset(auth, dto, file)`** with the session's stored fields. Response
   `{ id, status }` — `CREATED` or `DUPLICATE` (an already-uploaded file returns the existing id, as today).
5. On success the session record is deleted. Calling complete twice is harmless: the second call finds the checksum
   already stored and returns `DUPLICATE` with the same id.

### 4.5 Where the pieces live, and expiry

```
<media>/upload-sessions/<userId>/<sessionId>.json       the record: the fields above + receivedBytes, timestamps
<media>/upload-sessions/<userId>/<sessionId>.part       the bytes so far
<media>/upload-sessions/<userId>/<sessionId>.thumb.jpg  the small preview for the paused reminder (§5.5)
```
**Beside** `upload/`, not inside it: the `upload/` folder is crawled by the integrity untracked-files scan
(`server/src/services/integrity.service.ts`) and counted in per-user storage usage
(`server/src/gallery/utils/storage-usage.ts`), so part-files there would show up as untracked files and occupy
quota. `<media>/upload-sessions/` is not touched by either.

Records are written atomically (temp file + rename). **Expiry: 7 days** — a session older than that is deleted
(record + part) when a new upload starts and at server start. No database table is needed: a part-file plus a small
JSON record survives restarts and deploys.

### 4.6 Reuse: the finish is today's upload

The only new server behaviour is the plumbing up to "a finished file on disk". Once there,
`AssetMediaService.uploadAsset(auth, dto, file)` runs unchanged: duplicate detection, quota, the asset row,
`AssetExtractMetadata`, thumbnails, transcode jobs, the storage template and `moveUploadToBackend` (S3 write
backend) all apply. The gallery service injects `AssetMediaService` (both are providers in the same module —
`server/src/services/index.ts` lists `galleryServices` and `AssetMediaService` together).

### 4.7 Limits and guards (server)

| Guard | Where |
|---|---|
| 500 MB per file | `POST /api/uploads` (413) — the runaway backstop from §4; with pieces it now holds through the tunnel too |
| 8 MiB piece size (+ slack) | `PUT .../data` while streaming (413) |
| Quota | `POST /api/uploads` (early) and again inside `uploadAsset` |
| Content checksum | `.../complete` (sha1 of the assembled file vs. the session checksum) |
| Exiv2 blob, empty file | `.../complete`, using `gallery/utils/upload-guard.ts` rules |
| File type | `POST /api/uploads`, using the same `canUploadFile` rule as today |
| Ownership | every `:id` route: the session's userId must equal the signed-in user, else 404 |

## 5. Browser design

### 5.1 Routing by size

`fileUploadHandler` (every web upload entry point goes through it — album Add, drag-and-drop, other callers):

- **file ≤ 8 MiB** → today's single request, unchanged. Photos behave exactly as now.
- **file > 8 MiB** → the chunked path below.
- Shared-link uploads → today's single request.

### 5.2 The loop (new `web/src/lib/utils/chunked-upload.ts`)

1. **Video cap first** (§5.7) — a clip over 2 minutes is refused before anything else happens.
2. **Hash** the file in the existing worker (`hash-file.ts`) → sha1. `checkBulkUpload` still runs first: if the
   server already has the file, no bytes are sent (duplicate reported as today).
3. **Make a small preview** for the paused reminder (§5.5): while a video is open to read its length, grab one frame
   and shrink it (a photo is shrunk directly) → a small JPEG.
4. **Start or resume:** `POST /api/uploads` with the file's details, the album and the preview →
   `{ sessionId, chunkSize, receivedBytes }`.
5. **A mark is kept in the browser** (IndexedDB, keyed by the existing item id `web-<name>-<lastModified>`):
   `{ sessionId, size }` — so a reload can find the session again.
6. **Send pieces** from `receivedBytes`: slice, `PUT .../data?offset=`, advance by the returned `receivedBytes`.
   On 409 the server's number wins and the loop continues from there.
7. **Finish:** `POST .../complete` → `{ id, status }`. `DUPLICATE` counts as success, exactly as today.
8. **Afterwards the flow is today's:** `addAssetsToAlbumsMutation` adds it to the album, then the upload review
   list opens with the new ids. The browser mark is removed.

### 5.3 Progress

The piece's upload event is mapped to one number over the whole file (`bytesBeforeThisPiece + bytesSentThisPiece`
out of the file size) and handed to the existing `uploadAssetsStore.updateProgress` — the panel's bar, speed and
ETA work unchanged. Concurrency stays with the existing `ExecutorQueue` (2).

### 5.4 Retry, and the phone locking midway (§9 test 5)

- A failed or aborted piece is retried with backoff (1 s, 2 s, 4 s, 8 s …), re-reading the offset first so only
  what is missing is re-sent.
- When the tab is hidden (screen lock) the browser may kill the request in flight. On `visibilitychange → visible`
  (and on the `online` event) the loop asks the server for the offset and continues — **no user action**, because
  the file is still in the page's memory.
- A piece that fails for a permanent reason (400/413/checksum) stops the item with the error, as today.

### 5.5 After the tab was closed — the paused reminder (with a thumbnail)

The browser cannot re-read a file after the page is closed (iOS Safari has no way to re-open a previously chosen
file), and the iPhone Photos picker shows pictures, not file names. So the reminder identifies an unfinished upload
**by its picture** — decided by the owner 2026-12-22 (`chunked-upload-plan-2026-12-22.md` §4 item 5).

**When the app next opens** (the upload panel is on every page) and the signed-in user has unfinished uploads
(`GET /api/uploads`), the panel shows a paused bubble — "1 upload paused" — listing each one with:

- its **thumbnail** (the small preview made at pick time, §5.2 step 3), so it is recognised by sight in Photos;
- how far it got — e.g. **62% (81 MB of 135 MB)**;
- the album it was going into, and the time the upload started;
- *"Select this clip again in Photos to continue."*
- a **Dismiss** button — discards it (record, part-file and preview) instead of waiting out the 7 days.

Picking that file again in the album continues from the stored offset (§5.2 step 4; the start call's idempotency by
checksum brings the same session back even if the browser mark is gone, and from any browser or device signed in as
that user).

**Limits, stated rather than hidden:**
- The person still re-selects the file in Photos — the reminder turns "which one was it?" into a glance, not a
  search.
- The time shown is when the upload started, not when the clip was filmed: iPhone browsers report the time the file
  was handed over, and the true date is only known once the server reads the file's metadata after upload.
- A preview is best-effort: a format the browser cannot draw simply shows a generic icon.
- The reminder is per account (server-side), so it appears in any browser on any device signed in as that user.

### 5.6 The upload-in-progress guard

- **`beforeunload`:** in `UploadPanel.svelte` (mounted once in `routes/+layout.svelte`, already knowing whether
  uploads remain) — a `<svelte:window onbeforeunload={…}>` that calls `preventDefault()` only while an upload is in
  flight; nothing happens when idle. The pattern and a real-event test already exist in `RewindDay.svelte` /
  `rewind-day.spec.ts`. (The browser's own dialog text is fixed by the browser; our wording lives in the panel.)
- **The panel wording** is in §5.5. The panel already grabs a wake lock while uploads remain, so a phone stays
  awake during an upload where the browser allows it.

### 5.7 The 2-minute video cap

New `web/src/lib/utils/video-cap.ts`: read the duration of a picked video (`<video>` element + object URL +
`loadedmetadata`); cap = **120 s**. Checked in `fileUploadHandler` for video files **before** an item is added:

- over 120 s → that file is **refused**: a message naming the fix (trim in Photos/Gallery → Edit → drag the
  handles) and no upload starts for it;
- 120 s or under → proceeds; the known duration is sent with the start call;
- duration unreadable → allowed (do not block a legitimate clip on a metadata quirk).

**Wording (owner, 2026-12-22):** *"Videos can be up to 2 minutes. Trim this one in Photos, then try again."*

## 6. Failure and edge cases

| Case | Behaviour |
|---|---|
| Phone locks mid-upload | the request dies; on wake the loop re-reads the offset and continues (§5.4) |
| Connection drops (wifi → mobile data) | same retry path; the offset is re-read on `online` |
| Tab closed | the server keeps the pieces 7 days; picking the same file resumes (§5.5) |
| Browser reload mid-upload | same as tab closed |
| Server restarts / new deploy mid-upload | sessions are files; the upload continues after restart |
| Disk full / write error | the piece returns 500, the item shows an error, retry allowed |
| Session expired (7 days) | start creates a fresh session; the upload begins from 0 |
| Duplicate file | `checkBulkUpload` stops it before any transfer (as today); a duplicate found at complete returns `DUPLICATE` + the existing id |
| Piece retried after a lost reply | 200 with the server's offset; nothing is duplicated |
| Two files at once | today's queue semantics (2 at a time) |
| Cancel / dismiss an errored item | `DELETE /api/uploads/:id` discards the part-file |
| Dismiss a paused upload in the reminder | the session, its part-file and its preview are deleted on the server |
| Preview cannot be made (odd format) | the reminder shows a generic icon; the upload is unaffected |
| Video over 2 minutes | refused at pick time with the message; nothing is sent |

## 7. Security and privacy

- Every route is authenticated with the same guard and upload permission as `POST /api/assets`.
- A session id is a random UUID and belongs to the user who created it; any other user (or a signed-out request)
  gets 404 — existence is not revealed.
- Paths are derived from (authenticated user id, validated session id) only — never from client-supplied names.
- The 500 MB and piece-size caps bound what a request can write to disk.
- The preview is the same content as the file being uploaded; it is accepted only as a small image (cap ~100 KB)
  and is deleted with the session (finish, dismiss, or 7 days).
- Nothing new is public; no data leaves the HP that did not before.

## 8. Interactions with existing systems

- **Integrity scan / storage usage:** untouched — sessions live outside `upload/` (§4.5).
- **Storage template, metadata, transcode, thumbnails, S3 write backend:** unchanged — the finish is today's
  upload (§4.6).
- **OpenAPI / SDK:** the new endpoints appear in `open-api/immich-openapi-specs.json` and the generated SDK by the
  normal regen routine. The piece upload itself uses the browser's XHR (progress needs it), not the SDK.
- **Backup:** `<media>/upload-sessions/` is transient; the nightly DB + library backup is unaffected.
- **i18n:** new keys go in `i18n/gallery/en.json` (merged by `i18n/gallery/merge.mjs`): the refusal message (§5.7)
  and the paused reminder's strings (heading, "select this clip again", Dismiss).

## 9. Files to add or change

**Server**
- new `server/src/gallery/controllers/gallery-upload.controller.ts`
- new `server/src/gallery/services/gallery-upload.service.ts` (session store + preview, piece append, list, finish →
  `uploadAsset`)
- new `server/src/gallery/dtos/upload-session.dto.ts`
- `server/src/gallery/index.ts` — register controller + service
- new specs: `gallery-upload.service.spec.ts`, `gallery-upload.controller.spec.ts`

**Web**
- new `web/src/lib/utils/chunked-upload.ts` + `chunked-upload.spec.ts`
- new `web/src/lib/utils/video-cap.ts` + `video-cap.spec.ts`
- new `web/src/lib/utils/upload-thumbnail.ts` + spec — the small preview from a photo or a frame of a video
- `web/src/lib/utils/file-uploader.ts` — route by size, video cap, duration + album + preview in the payload
- `web/src/lib/utils.ts` — `uploadRequest`: accept a `Blob` body, extra headers
- `web/src/lib/stores/upload.ts` — a `paused` state/message
- `web/src/routes/UploadPanel.svelte` (+ spec) — `beforeunload`, and the paused reminder list (preview, progress,
  album, time, Dismiss)
- `i18n/gallery/en.json` — the refusal wording and the reminder strings (~5–6 keys)

**Generated:** `open-api/immich-openapi-specs.json`, `packages/sdk/src/fetch-client.ts` (the regen routine).
**Docs:** this design moves into `specs/` with the code; `briefing.md` §16 record on completion.
**No migration, no schema change.**

## 10. Test plan

**Server specs**
- start: new session; the same checksum returns the existing session with its offset; over 500 MB → 413; zero size
  → 400; unsupported type → 400; quota exceeded → 400; another user's `:id` → 404.
- piece: append at the right offset; offset below received (lost reply) → 200 unchanged; offset above → 409 with
  the offset; oversize piece → 413; body past `size` → 400; after `size` reached → 409.
- complete: short file → 400; checksum mismatch → 400 + session removed; success → `uploadAsset` called with the
  expected file and fields; second complete → `DUPLICATE` with the same id.
- list / dismiss: only the caller's unfinished sessions are listed, with preview flag, album and started time; an
  oversized preview is ignored (upload still accepted); dismiss removes record, part-file and preview; another
  user's `:id` → 404.
- expiry: a session older than 7 days is removed on start.

**Web specs**
- chunked path: 3-piece happy path with right offsets; abort mid-piece → re-read offset → completes; 409 resync;
  retry backoff; finalise retry; progress totals equal the file size; duplicate counted as today (the existing
  `file-uploader.spec.ts` patterns).
- routing: ≤ 8 MiB uses `uploadRequest` once; > 8 MiB uses the chunked path.
- video cap: over → refused with the message and no upload; under → uploads; unreadable → uploads.
- guard: `beforeunload` prevented only while uploads remain (real `BeforeUnloadEvent`, copying `rewind-day.spec.ts`).
- preview: a small JPEG is produced from an image and from a video frame (canvas stubbed); a format that cannot be
  drawn yields no preview and does not block the upload.
- reminder: the panel lists unfinished uploads with preview, progress, album and time; Dismiss calls the delete.

**Live checks after deploy**
- A photo uploads exactly as before.
- The phone test (§9 test 5): a 2-minute clip from the phone over mobile data via `journal.astute9.com`; **lock the
  phone midway**; unlock — it finishes without touching anything.
- Close the tab midway, reopen the app → the paused reminder lists the upload with its picture, progress and album;
  pick the same file → it continues from the offset; Dismiss removes it.
- A clip over 2 minutes is refused at pick time with the message.
- No closing prompt when nothing is uploading.

## 11. Rollout

- No migration; no flags. The old single-request path remains for small files and shared links.
- Deployed by the usual routine after the tunnel work. Rollback = the previous pinned image; unfinished sessions are
  ignored by the old build (files in `upload-sessions/` only).

## 12. Decisions taken on review (owner, 2026-12-22)

All settled — the full list is `chunked-upload-plan-2026-12-22.md` §4. In brief: 8 MiB pieces and threshold; sessions
beside the upload folder for 7 days; the refusal wording quoted in §5.7; **the paused reminder with a thumbnail**
(§5.5); the 2-minute cap **in the browser only**; 500 MB backstop; duplicates skipped as today; the closing warning
only while uploading; a clip whose length cannot be read is allowed; shared links untouched here (a separate item
will hide/remove them). Nothing is open; only cosmetic wording (the reminder's heading and the Dismiss label) is
left to choose while building.

## 13. Alternatives considered

See `chunked-upload-plan-2026-12-22.md` §3 — A (chosen) vs B (TUS: `@tus/server` + `@tus/file-store` +
`tus-js-client`), and why B was set aside. Parallel piece uploads were considered and dropped: the link is
per-request limited, and a single sequential stream keeps offsets and resume simple.
