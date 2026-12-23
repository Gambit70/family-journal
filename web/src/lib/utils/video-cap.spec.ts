import { describe, expect, it } from 'vitest';
import { MAX_VIDEO_DURATION_SECONDS, getVideoDuration, isVideoTooLong } from './video-cap';

describe('video cap', () => {
  it('is two minutes', () => {
    expect(MAX_VIDEO_DURATION_SECONDS).toBe(120);
  });

  it('allows 120 seconds and refuses anything over', () => {
    expect(isVideoTooLong(0.5)).toBe(false);
    expect(isVideoTooLong(120)).toBe(false);
    expect(isVideoTooLong(120.5)).toBe(true);
    expect(isVideoTooLong(375)).toBe(true);
  });

  it('counts a clip the phone reports as a shade over two minutes as two minutes', () => {
    expect(isVideoTooLong(120.04)).toBe(false);
    expect(isVideoTooLong(120.4)).toBe(false);
    expect(isVideoTooLong(120.49)).toBe(false);
    expect(isVideoTooLong(120.51)).toBe(true);
  });

  it('allows a clip whose length could not be read', () => {
    expect(isVideoTooLong(undefined)).toBe(false);
  });

  it('reads no duration for a file that is not a video', async () => {
    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(getVideoDuration(file)).resolves.toBeUndefined();
  });

  it('returns undefined for video bytes the browser cannot read', async () => {
    const file = new File([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], 'broken.mp4', { type: 'video/mp4' });
    await expect(getVideoDuration(file)).resolves.toBeUndefined();
  });
});
