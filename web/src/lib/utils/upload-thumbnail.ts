// Gallery (2026-12-22 — `chunked-upload-design-2026-12-22.md` §5.5): a small JPEG preview made in the browser
// when a file is picked, sent with the start of a chunked upload and shown in the paused reminder. On an iPhone
// the Photos picker shows pictures, not file names, so the picture is how the person recognises the clip again.
// Best-effort throughout: a format the browser cannot draw yields undefined and never blocks an upload.

/** Longest edge of the preview, in pixels. */
const MAX_EDGE = 160;
/** The server ignores anything bigger than ~100 KB; stay well under it. */
const MAX_DATA_URL_LENGTH = 90 * 1024;
const FRAME_TIMEOUT_MS = 10_000;

const shrink = (source: CanvasImageSource, width: number, height: number): string | undefined => {
  if (!width || !height) {
    return undefined;
  }

  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    return undefined;
  }

  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
  return dataUrl.length <= MAX_DATA_URL_LENGTH ? dataUrl : undefined;
};

const loadImage = (url: string) =>
  new Promise<HTMLImageElement | undefined>((resolve) => {
    const image = new Image();
    let settled = false;
    const finish = (loaded: HTMLImageElement | undefined) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(loaded);
    };
    image.onload = () => finish(image);
    image.onerror = () => finish(undefined);
    setTimeout(() => finish(undefined), FRAME_TIMEOUT_MS);
    image.src = url;
  });

/** One frame of a video, a second in (or from the start when the clip is shorter than that). */
const loadVideoFrame = (url: string) =>
  new Promise<HTMLVideoElement | undefined>((resolve) => {
    const video = document.createElement('video');
    let settled = false;
    const finish = (loaded: HTMLVideoElement | undefined) => {
      if (settled) {
        return;
      }
      settled = true;
      if (!loaded) {
        video.removeAttribute('src');
        video.load();
      }
      resolve(loaded);
    };
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      video.currentTime = Math.min(1, duration / 2);
    };
    video.onseeked = () => finish(video);
    video.onerror = () => finish(undefined);
    setTimeout(() => finish(undefined), FRAME_TIMEOUT_MS);
    video.src = url;
  });

export const makeUploadThumbnail = async (file: File): Promise<string | undefined> => {
  if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
    return undefined;
  }

  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith('image/')) {
      const image = await loadImage(url);
      return image ? shrink(image, image.naturalWidth, image.naturalHeight) : undefined;
    }
    const video = await loadVideoFrame(url);
    return video ? shrink(video, video.videoWidth, video.videoHeight) : undefined;
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(url);
  }
};
