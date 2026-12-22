// Gallery (2026-12-22 — `chunked-upload-design-2026-12-22.md` §5.6): the upload-in-progress guard. The browser
// shows its own (fixed) message before leaving a page whose `beforeunload` handler calls preventDefault; the
// handler must fire only while something is uploading and never when idle. The promise-resume wording lives in
// the upload panel — once chunking exists, closing the tab pauses the upload rather than destroying it.

export const warnBeforeUnload = (event: BeforeUnloadEvent, remainingUploads: number): void => {
  if (remainingUploads <= 0) {
    return;
  }

  event.preventDefault();
  // Browsers that predate preventDefault() here only prompt when returnValue is set; the compat rule flags
  // the (deprecated but universally supported) property itself. Same treatment as RewindDay's guard.
  // eslint-disable-next-line tscompat/tscompat
  event.returnValue = '';
};
