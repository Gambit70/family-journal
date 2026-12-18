import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import type { AlbumResponseDto } from '@immich/sdk';
import { toastManager } from '@immich/ui';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

vi.mock('@immich/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@immich/ui')>();
  return {
    ...actual,
    toastManager: { success: vi.fn(), info: vi.fn(), primary: vi.fn(), warning: vi.fn(), danger: vi.fn() },
  };
});

// Loaded after the sdk mock (browser mode: a static import would link the component's query module
// to the real SDK before the mock is registered — same pattern as TagPeopleModal.spec.ts).
let UploadReviewModal: typeof import('./UploadReviewModal.svelte').default;
beforeAll(async () => {
  UploadReviewModal = (await import('./UploadReviewModal.svelte')).default;
});

const alex = { id: 'p1', name: 'Alex' };
const sam = { id: 'p2', name: 'Sam' };
const album = {
  id: 'album-1',
  albumName: 'Kids',
  albumUsers: [],
  people: [alex, sam],
} as unknown as AlbumResponseDto;

const infoFor = (id: string, day: string, description = '') => ({
  id,
  localDateTime: `${day}T08:30:00.000Z`,
  exifInfo: { description },
});

const render = (assetIds: string[], target: AlbumResponseDto = album, onClose = vi.fn()) =>
  renderWithTooltips(UploadReviewModal, { album: target, assetIds, onClose });

describe('UploadReviewModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sdkMock.getAlbumPeople.mockResolvedValue([alex, sam]);
    sdkMock.getAssetInfo.mockImplementation((({ id }: { id: string }) =>
      Promise.resolve(id === 'asset-2' ? infoFor(id, '2026-12-12') : infoFor(id, '2026-12-11'))) as never);
    sdkMock.updateAsset.mockResolvedValue({ id: 'asset-1' } as never);
    sdkMock.setAssetPeople.mockResolvedValue([]);
  });

  it('lists each uploaded memory with its own caption box, date and people checkboxes', async () => {
    await render(['asset-1', 'asset-2']);

    await vi.waitFor(() => expect(page.getByTestId('upload-review-item').elements()).toHaveLength(2));
    expect(page.getByTestId('upload-review-thumbnail').elements()).toHaveLength(2);
    expect(page.getByTestId('upload-review-caption').elements()).toHaveLength(2);
    expect(page.getByTestId('upload-review-person').elements()).toHaveLength(4);
    await expect.element(page.getByTestId('upload-review-date').nth(0)).toHaveTextContent('Fri, Dec 11, 2026');
    await expect.element(page.getByTestId('upload-review-date').nth(1)).toHaveTextContent('Sat, Dec 12, 2026');
    for (const box of page.getByRole('checkbox', { name: 'Alex' }).elements()) {
      expect(box.getAttribute('aria-checked')).toBe('false');
    }
  });

  it('saves a caption on the one memory it was typed in and leaves the other alone', async () => {
    const onClose = vi.fn();
    await render(['asset-1', 'asset-2'], album, onClose);
    await vi.waitFor(() => expect(page.getByTestId('upload-review-caption').elements()).toHaveLength(2));

    await userEvent.fill(page.getByTestId('upload-review-caption').nth(0), '  First day  ');
    await userEvent.click(page.getByTestId('upload-review-save'));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sdkMock.updateAsset).toHaveBeenCalledTimes(1);
    expect(sdkMock.updateAsset).toHaveBeenCalledWith({ id: 'asset-1', updateAssetDto: { description: 'First day' } });
    expect(sdkMock.setAssetPeople).not.toHaveBeenCalled();
    expect(vi.mocked(toastManager.success)).toHaveBeenCalledWith('album_upload_review_saved');
  });

  it('tags only the memory whose people were ticked — never the whole upload', async () => {
    const onClose = vi.fn();
    await render(['asset-1', 'asset-2'], album, onClose);
    await vi.waitFor(() => expect(page.getByTestId('upload-review-item').elements()).toHaveLength(2));

    await page.getByRole('checkbox', { name: 'Sam' }).nth(1).click();
    await userEvent.click(page.getByTestId('upload-review-save'));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sdkMock.setAssetPeople).toHaveBeenCalledTimes(1);
    expect(sdkMock.setAssetPeople).toHaveBeenCalledWith({ id: 'asset-2', setAssetPeopleDto: { personIds: ['p2'] } });
    expect(sdkMock.updateAsset).not.toHaveBeenCalled();
  });

  it('writes nothing when nothing changed, and closing skips the list', async () => {
    const onClose = vi.fn();
    await render(['asset-1'], album, onClose);
    await vi.waitFor(() => expect(page.getByTestId('upload-review-caption').elements()).toHaveLength(1));

    await userEvent.click(page.getByTestId('upload-review-save'));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sdkMock.updateAsset).not.toHaveBeenCalled();
    expect(sdkMock.setAssetPeople).not.toHaveBeenCalled();
  });

  it('offers captions only when the album has no people', async () => {
    const onClose = vi.fn();
    const noPeople = { id: 'album-2', albumName: 'Empty', albumUsers: [] } as unknown as AlbumResponseDto;
    sdkMock.getAlbumPeople.mockResolvedValue([]);
    await render(['asset-1'], noPeople, onClose);
    await vi.waitFor(() => expect(page.getByTestId('upload-review-caption').elements()).toHaveLength(1));

    expect(page.getByRole('checkbox').elements()).toHaveLength(0);
    await userEvent.fill(page.getByTestId('upload-review-caption').nth(0), 'Just us');
    await userEvent.click(page.getByTestId('upload-review-save'));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sdkMock.updateAsset).toHaveBeenCalledWith({ id: 'asset-1', updateAssetDto: { description: 'Just us' } });
  });

  it('shows the failure and stays open when a memory cannot be saved', async () => {
    const onClose = vi.fn();
    sdkMock.updateAsset.mockRejectedValue(new Error('boom'));
    await render(['asset-1'], album, onClose);
    await vi.waitFor(() => expect(page.getByTestId('upload-review-caption').elements()).toHaveLength(1));

    await userEvent.fill(page.getByTestId('upload-review-caption').nth(0), 'First day');
    await userEvent.click(page.getByTestId('upload-review-save'));

    await expect.element(page.getByTestId('upload-review-failure')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
