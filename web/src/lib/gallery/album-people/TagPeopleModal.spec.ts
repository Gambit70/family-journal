import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import type { AlbumResponseDto } from '@immich/sdk';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

// Loaded after the sdk mock: in browser mode a static import would link the component's query
// module to the real SDK before the mock is registered (same pattern as AlbumEditModal.spec.ts).
let TagPeopleModal: typeof import('./TagPeopleModal.svelte').default;
beforeAll(async () => {
  TagPeopleModal = (await import('./TagPeopleModal.svelte')).default;
});

const alex = { id: 'p1', name: 'Alex' };
const sam = { id: 'p2', name: 'Sam' };
const album = {
  id: 'album-1',
  albumName: 'Kids',
  albumUsers: [],
  people: [alex, sam],
} as unknown as AlbumResponseDto;

describe('TagPeopleModal', () => {
  beforeEach(() => {
    sdkMock.getAlbumPeople.mockReset();
    sdkMock.getAlbumPeople.mockResolvedValue([alex, sam]);
    sdkMock.setAssetPeople.mockReset();
    sdkMock.setAssetPeople.mockResolvedValue([sam]);
    sdkMock.getAssetInfo.mockReset();
    sdkMock.getAssetInfo.mockResolvedValue({ id: 'asset-1', taggedPeople: [sam] } as never);
  });

  it('offers the album people, pre-ticked with the current tags', async () => {
    await renderWithTooltips(TagPeopleModal, {
      album,
      assetIds: ['asset-1'],
      initialPersonIds: [alex.id],
      onClose: vi.fn(),
    });

    await expect.element(page.getByRole('checkbox', { name: 'Alex' })).toHaveAttribute('aria-checked', 'true');
    await expect.element(page.getByRole('checkbox', { name: 'Sam' })).toHaveAttribute('aria-checked', 'false');
  });

  it('saves the chosen people on the memory and closes', async () => {
    const onClose = vi.fn();
    await renderWithTooltips(TagPeopleModal, {
      album,
      assetIds: ['asset-1'],
      initialPersonIds: [alex.id],
      onClose,
    });

    await userEvent.click(page.getByRole('checkbox', { name: 'Sam' }));
    await userEvent.click(page.getByRole('checkbox', { name: 'Alex' }));
    await userEvent.click(page.getByTestId('album-people-save'));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sdkMock.setAssetPeople).toHaveBeenCalledWith({
      id: 'asset-1',
      setAssetPeopleDto: { personIds: [sam.id] },
    });
    expect(sdkMock.getAssetInfo).toHaveBeenCalledWith({ id: 'asset-1' });
  });

  it('tells the owner to add people first when the album has none', async () => {
    sdkMock.getAlbumPeople.mockResolvedValue([]);
    const emptyAlbum = { id: 'album-2', albumName: 'Empty', albumUsers: [] } as unknown as AlbumResponseDto;

    await renderWithTooltips(TagPeopleModal, {
      album: emptyAlbum,
      assetIds: ['asset-1'],
      onClose: vi.fn(),
    });

    await expect.element(page.getByText('album_people_none')).toBeInTheDocument();
    await expect.element(page.getByRole('checkbox')).not.toBeInTheDocument();
  });
});
