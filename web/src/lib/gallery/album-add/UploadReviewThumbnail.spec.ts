import { renderWithTooltips } from '#test/unit/helpers.ts';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Loaded after the test's mocks (browser mode: a static import would link the module graph before
// the mocks are registered — same pattern as TagPeopleModal.spec.ts).
let UploadReviewThumbnail: typeof import('./UploadReviewThumbnail.svelte').default;
beforeAll(async () => {
  UploadReviewThumbnail = (await import('./UploadReviewThumbnail.svelte')).default;
});

const img = () => document.querySelector<HTMLImageElement>('[data-testid="upload-review-thumbnail-img"]');
const missing = () => document.querySelector('[data-testid="upload-review-thumbnail-missing"]');

describe('UploadReviewThumbnail', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('requests the thumbnail without a cache key first, then retries with a fresh one', async () => {
    vi.useFakeTimers();
    await renderWithTooltips(UploadReviewThumbnail, { assetId: 'asset-1', retryDelayMs: 1000, maxRetries: 3 });

    expect(img()).not.toBeNull();
    expect(img()!.getAttribute('src')).toContain('/assets/asset-1/thumbnail');
    expect(img()!.getAttribute('src')).not.toContain('c=retry-');

    img()!.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(1000);
    flushSync();

    expect(img()!.getAttribute('src')).toContain('c=retry-1');
    expect(missing()).toBeNull();
  });

  it('gives up with a placeholder after maxRetries failed attempts', async () => {
    vi.useFakeTimers();
    await renderWithTooltips(UploadReviewThumbnail, { assetId: 'asset-1', retryDelayMs: 1000, maxRetries: 2 });

    for (const attempt of [1, 2]) {
      img()!.dispatchEvent(new Event('error'));
      await vi.advanceTimersByTimeAsync(1000);
      flushSync();
      expect(img()!.getAttribute('src')).toContain(`c=retry-${attempt}`);
    }

    // The next failure is past the cap: the image is replaced by the placeholder.
    img()!.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(1000);
    flushSync();

    expect(img()).toBeNull();
    expect(missing()).not.toBeNull();
  });

  it('stops retrying once the thumbnail has loaded', async () => {
    vi.useFakeTimers();
    await renderWithTooltips(UploadReviewThumbnail, { assetId: 'asset-1', retryDelayMs: 1000, maxRetries: 1 });

    img()!.dispatchEvent(new Event('load'));
    const loadedSrc = img()!.getAttribute('src');
    flushSync();

    img()!.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(5000);
    flushSync();

    expect(img()!.getAttribute('src')).toBe(loadedSrc);
    expect(missing()).toBeNull();
  });
});
