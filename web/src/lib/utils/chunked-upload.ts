import { sleep, uploadRequest } from '#lib/utils.ts';
import {
  AssetVisibility,
  completeUpload,
  getBaseUrl,
  getUploadStatus,
  startUpload,
  type AssetMediaResponseDto,
  type StartUploadDto,
} from '@immich/sdk';

// Gallery (2026-12-22 — `chunked-upload-design-2026-12-22.md`): the chunked upload loop for files over 8 MiB.
//
// 1. `startUpload` is keyed by (user, sha1 checksum): picking the same file again returns the unfinished
//    session with the bytes the server already has — that is the resume, with no browser-side record needed.
// 2. Pieces go up one at a time through the ordinary XHR uploader (PUT /uploads/:id/data?offset=N), so the
//    panel's progress, speed and ETA keep working and logging out still cancels everything.
// 3. A failed piece is retried with backoff; while the tab is hidden or the device is offline the loop waits
//    for it to come back and re-reads the server's byte count first — the phone-lock case (briefing §9 test 5).
// 4. The finish is POST /uploads/:id/complete, which runs the ordinary upload path and is idempotent.

export const CHUNKED_UPLOAD_THRESHOLD = 8 * 1024 * 1024;

const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15_000, 30_000];
const MAX_ATTEMPTS = 8;

/** Files up to the threshold keep today's single request; only larger files go up in pieces. */
export const shouldUseChunkedUpload = (file: File): boolean => file.size > CHUNKED_UPLOAD_THRESHOLD;

export interface ChunkedUploadParams {
  file: File;
  /** sha1 of the whole file, hex — the session key and the checksum the server verifies at the end. */
  checksum: string;
  albumId?: string;
  isLockedAssets?: boolean;
  durationSeconds?: number;
  thumbnail?: string;
  onProgress?: (loaded: number, total: number) => void;
  onPaused?: (paused: boolean) => void;
}

/** Our XHR error carries `statusCode` + `details`; the SDK's carries `status` + `data`. Accept both. */
const errorStatus = (error: unknown): number | undefined => {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const candidate = error as { statusCode?: unknown; status?: unknown };
  if (typeof candidate.statusCode === 'number') {
    return candidate.statusCode;
  }
  return typeof candidate.status === 'number' ? candidate.status : undefined;
};

const receivedFrom = (value: unknown): number | undefined => {
  const receivedBytes = (value as { receivedBytes?: unknown } | undefined)?.receivedBytes;
  return typeof receivedBytes === 'number' ? receivedBytes : undefined;
};

const errorReceived = (error: unknown): number | undefined => {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const candidate = error as { details?: unknown; data?: unknown };
  return receivedFrom(candidate.details) ?? receivedFrom(candidate.data);
};

const isAbort = (error: unknown) => error instanceof Error && error.name === 'AbortError';

const isWaitingEnvironment = () =>
  (typeof navigator !== 'undefined' && navigator.onLine === false) ||
  (typeof document !== 'undefined' && document.hidden);

/** Resolves when the tab is visible again or the device is back online. */
const waitUntilVisibleOrOnline = () =>
  new Promise<void>((resolve) => {
    const done = () => {
      window.removeEventListener('online', done);
      document.removeEventListener('visibilitychange', onVisible);
      resolve();
    };
    const onVisible = () => {
      if (!document.hidden) {
        done();
      }
    };
    window.addEventListener('online', done);
    document.addEventListener('visibilitychange', onVisible);
  });

const waitForRetry = async (attempt: number, onPaused?: (paused: boolean) => void) => {
  if (isWaitingEnvironment()) {
    onPaused?.(true);
    await waitUntilVisibleOrOnline();
    onPaused?.(false);
  } else {
    await sleep(RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)]);
  }
};

export const chunkedUpload = async ({
  file,
  checksum,
  albumId,
  isLockedAssets = false,
  durationSeconds,
  thumbnail,
  onProgress,
  onPaused,
}: ChunkedUploadParams): Promise<AssetMediaResponseDto> => {
  const fileCreatedAt = new Date(file.lastModified).toISOString();
  const start: StartUploadDto = {
    filename: file.name,
    size: file.size,
    fileCreatedAt,
    fileModifiedAt: fileCreatedAt,
    checksum,
    duration: durationSeconds === undefined ? undefined : Math.round(durationSeconds * 1000),
    albumId,
    thumbnail,
    isFavorite: false,
    visibility: isLockedAssets ? AssetVisibility.Locked : undefined,
  };

  const session = await startUpload({ startUploadDto: start });
  let received = session.receivedBytes;
  let attempt = 0;
  onProgress?.(received, file.size);

  const resync = async () => {
    received = (await getUploadStatus({ id: session.sessionId })).receivedBytes;
    onProgress?.(received, file.size);
  };

  for (;;) {
    while (received < file.size) {
      const piece = file.slice(received, received + session.chunkSize);
      try {
        const response = await uploadRequest<{ receivedBytes: number }>({
          url: `${getBaseUrl()}/uploads/${session.sessionId}/data?offset=${received}`,
          method: 'PUT',
          data: piece,
          onUploadProgress: (event) => onProgress?.(Math.min(received + event.loaded, file.size), file.size),
        });
        received = receivedFrom(response.data) ?? received + piece.size;
        attempt = 0;
        onProgress?.(received, file.size);
      } catch (error) {
        if (isAbort(error)) {
          throw error;
        }
        const status = errorStatus(error);
        if (status === 409) {
          // the server's count wins: a retried piece after a lost reply, or a piece ahead of what it has
          const fromServer = errorReceived(error);
          if (fromServer !== undefined) {
            received = fromServer;
            onProgress?.(received, file.size);
            continue;
          }
          await resync();
          continue;
        }
        if (status !== undefined && status >= 400 && status < 500) {
          // 400 / 413 and friends are permanent: the item shows the error and keeps its Retry button
          throw error;
        }
        attempt += 1;
        if (attempt > MAX_ATTEMPTS) {
          throw error;
        }
        await waitForRetry(attempt, onPaused);
        try {
          await resync();
        } catch {
          // still unreachable — the next iteration retries the piece as it was
        }
      }
    }

    try {
      return await completeUpload({ id: session.sessionId });
    } catch (error) {
      const status = errorStatus(error);
      const remaining = errorReceived(error);
      if (status === 400 && remaining !== undefined && remaining < file.size) {
        // the server has fewer bytes than we thought — send the rest from its count
        received = remaining;
        onProgress?.(received, file.size);
        continue;
      }
      if (status !== undefined && status >= 400 && status < 500) {
        throw error;
      }
      attempt += 1;
      if (attempt > MAX_ATTEMPTS) {
        throw error;
      }
      await waitForRetry(attempt, onPaused);
    }
  }
};
