// Gallery (2026-12-22 — `chunked-upload-design-2026-12-22.md` §5.7): the 2-minute video cap. Detect, don't trim:
// read the clip's length from its own metadata when it is picked, and let the caller refuse anything longer with
// a message naming the fix (trim it in Photos). A length the browser cannot read is allowed through — refusing
// on a metadata quirk would block a legitimate clip, and the server's 500 MB backstop still applies.

export const MAX_VIDEO_DURATION_SECONDS = 120;

const METADATA_TIMEOUT_MS = 10_000;

const isVideoFile = (file: File) => file.type.startsWith('video/');

/** The clip's length in seconds, or undefined when the file is not a video or its length cannot be read. */
export const getVideoDuration = (file: File): Promise<number | undefined> => {
  if (!isVideoFile(file)) {
    return Promise.resolve(undefined);
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;
    const finish = (duration: number | undefined) => {
      if (settled) {
        return;
      }
      settled = true;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(duration);
    };

    video.preload = 'metadata';
    video.addEventListener(
      'loadedmetadata',
      () => {
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
        finish(duration);
      },
      { once: true },
    );
    video.addEventListener('error', () => finish(undefined), { once: true });
    // a file the browser stalls on must not hold the upload up forever
    setTimeout(() => finish(undefined), METADATA_TIMEOUT_MS);
    video.src = url;
  });
};

// A clip the phone calls "exactly 2:00" is often a shade over it (120.0x s), so round to the nearest second
// before comparing: up to 120.4 s counts as two minutes and is allowed; 120.5 s and up is refused.
// (Owner decision, 2026-12-23, after a 2:00 clip was refused on the phone.)
export const isVideoTooLong = (durationSeconds: number | undefined): boolean =>
  durationSeconds !== undefined && Math.round(durationSeconds) > MAX_VIDEO_DURATION_SECONDS;
