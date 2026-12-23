import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { queryClient } from '#lib/queries/client.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import { TimeBucketSize } from '@immich/sdk';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';

const { gotoMock } = vi.hoisted(() => ({ gotoMock: vi.fn() }));

vi.mock('$app/navigation', async () => ({
  ...(await import('#test/unit/mocks/app-navigation.ts')),
  goto: gotoMock,
}));

// Loaded after the sdk mock (browser mode: a static import would link the component's query module
// to the real SDK before the mock is registered).
let AlbumCalendar: typeof import('./AlbumCalendar.svelte').default;
beforeAll(async () => {
  AlbumCalendar = (await import('./AlbumCalendar.svelte')).default;
});

const day = '2026-12-11';
const dayCell = () => page.getByTestId(`album-calendar-day-${day}`);

describe('AlbumCalendar — opening a day (Phase E)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient.clear();
    gotoMock.mockResolvedValue(undefined);
    sdkMock.getTimeBuckets.mockResolvedValue([{ timeBucket: day, count: 1 }] as never);
  });

  // The covers are a second request. A tap before they land used to fall through to the day list;
  // the day's own bucket names its single memory, so the memory still opens directly.
  it('opens a one-memory day directly even before the covers have arrived', async () => {
    sdkMock.getTimeBucketCovers.mockImplementation((() => new Promise(() => {})) as never);
    sdkMock.getTimeBucket.mockResolvedValue({ id: ['asset-1'] } as never);
    await renderWithTooltips(AlbumCalendar, { albumId: 'album-1' });

    await expect.element(dayCell()).toBeEnabled();
    await dayCell().click();

    await vi.waitFor(() =>
      expect(gotoMock).toHaveBeenCalledWith(`/albums/album-1/photos/asset-1?from=${day}&to=${day}&calendar=2026-12`),
    );
    expect(sdkMock.getTimeBucket).toHaveBeenCalledWith(
      expect.objectContaining({ albumId: 'album-1', bucketSize: TimeBucketSize.Day, timeBucket: day }),
    );
  });

  it('uses the cover when it is there and asks the day bucket nothing', async () => {
    sdkMock.getTimeBucketCovers.mockResolvedValue([
      { timeBucket: day, representativeAssetId: 'asset-1', representativeIsNote: false, representativeRatio: 1 },
    ] as never);
    await renderWithTooltips(AlbumCalendar, { albumId: 'album-1' });

    // The thumbnail is the cover, so waiting for it is waiting for the covers response.
    await vi.waitFor(() => expect(dayCell().element().querySelector('img')).not.toBeNull());
    await dayCell().click();

    await vi.waitFor(() =>
      expect(gotoMock).toHaveBeenCalledWith(`/albums/album-1/photos/asset-1?from=${day}&to=${day}&calendar=2026-12`),
    );
    expect(sdkMock.getTimeBucket).not.toHaveBeenCalled();
  });

  it('opens the day list for a day holding more than one memory', async () => {
    sdkMock.getTimeBuckets.mockResolvedValue([{ timeBucket: day, count: 2 }] as never);
    sdkMock.getTimeBucketCovers.mockImplementation((() => new Promise(() => {})) as never);
    await renderWithTooltips(AlbumCalendar, { albumId: 'album-1' });

    await expect.element(dayCell()).toBeEnabled();
    await dayCell().click();

    await vi.waitFor(() =>
      expect(gotoMock).toHaveBeenCalledWith(`/albums/album-1?from=${day}&to=${day}&calendar=2026-12`),
    );
    expect(sdkMock.getTimeBucket).not.toHaveBeenCalled();
  });

  it('falls back to the day list when the day bucket cannot be read', async () => {
    sdkMock.getTimeBucketCovers.mockImplementation((() => new Promise(() => {})) as never);
    sdkMock.getTimeBucket.mockRejectedValue(new Error('offline'));
    await renderWithTooltips(AlbumCalendar, { albumId: 'album-1' });

    await expect.element(dayCell()).toBeEnabled();
    await dayCell().click();

    await vi.waitFor(() =>
      expect(gotoMock).toHaveBeenCalledWith(`/albums/album-1?from=${day}&to=${day}&calendar=2026-12`),
    );
  });

  // Owner, 2026-12-24: the delete is sent after the viewer has already left for the calendar, so the
  // buckets fetched on the way in still showed the deleted photo. The delete event has to refresh them —
  // no manual page reload.
  it('clears a day when its last memory is deleted, without a manual reload', async () => {
    sdkMock.getTimeBuckets
      .mockResolvedValueOnce([{ timeBucket: day, count: 1 }] as never)
      .mockResolvedValue([] as never);
    sdkMock.getTimeBucketCovers.mockImplementation((() => new Promise(() => {})) as never);
    await renderWithTooltips(AlbumCalendar, { albumId: 'album-1' });

    await expect.element(dayCell()).toBeEnabled();

    eventManager.emit('AssetsDelete', ['asset-1']);

    await expect.element(dayCell()).toBeDisabled();
    expect(sdkMock.getTimeBuckets).toHaveBeenCalledTimes(2);
  });
});
