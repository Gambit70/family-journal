import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { queryClient } from '#lib/queries/client.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import { AlbumUserRole } from '@immich/sdk';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

// The spec's own vi.mock makes Vitest register this file's mocks up front — without it the
// statically imported queryClient evaluates @immich/sdk before sdk.mock.ts's mock applies and the
// "mock" ends up being the real module (same pattern as AlbumCalendar.svelte.spec.ts).
vi.mock('$app/navigation', async () => await import('#test/unit/mocks/app-navigation.ts'));

// Loaded after the sdk mock (browser mode: a static import would link the query module to the real
// SDK before the mock is registered — same pattern as TagPeopleModal.spec.ts).
let AddAlbumsModal: typeof import('./AddAlbumsModal.svelte').default;
beforeAll(async () => {
  AddAlbumsModal = (await import('./AddAlbumsModal.svelte')).default;
});

describe('AddAlbumsModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient.clear();
    sdkMock.getAdminUserAlbums.mockResolvedValue([
      { albumId: 'a1', albumName: 'Naomi & Gemma', role: AlbumUserRole.Editor },
      { albumId: 'a2', albumName: 'Other family', role: null },
    ]);
    sdkMock.setAdminUserAlbum.mockResolvedValue({
      albumId: 'a2',
      albumName: 'Other family',
      role: AlbumUserRole.Editor,
    });
  });

  it('offers only the albums the user has no access to', async () => {
    await renderWithTooltips(AddAlbumsModal, { userId: 'user-1', onClose: vi.fn() });

    await expect.element(page.getByRole('button', { name: 'Other family' })).toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Naomi & Gemma' })).not.toBeInTheDocument();
  });

  it('adds the picked albums as Editor and closes', async () => {
    const onClose = vi.fn();
    await renderWithTooltips(AddAlbumsModal, { userId: 'user-1', onClose });

    await userEvent.click(page.getByRole('button', { name: 'Other family' }));
    await userEvent.click(page.getByRole('button', { name: 'add' }));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sdkMock.setAdminUserAlbum).toHaveBeenCalledWith({
      id: 'user-1',
      albumId: 'a2',
      setAdminUserAlbumDto: { role: AlbumUserRole.Editor },
    });
  });

  it('says so when the user already has every album', async () => {
    sdkMock.getAdminUserAlbums.mockResolvedValue([
      { albumId: 'a1', albumName: 'Naomi & Gemma', role: AlbumUserRole.Editor },
    ]);

    await renderWithTooltips(AddAlbumsModal, { userId: 'user-1', onClose: vi.fn() });

    await expect.element(page.getByTestId('add-albums-none')).toHaveTextContent('admin_user_albums_all_added');
  });

  it('shows the failure and stays open when the server refuses', async () => {
    sdkMock.setAdminUserAlbum.mockRejectedValue(new Error('refused'));
    const onClose = vi.fn();
    await renderWithTooltips(AddAlbumsModal, { userId: 'user-1', onClose });

    await userEvent.click(page.getByRole('button', { name: 'Other family' }));
    await userEvent.click(page.getByRole('button', { name: 'add' }));

    await expect.element(page.getByTestId('add-albums-failure')).toHaveTextContent('admin_user_albums_failed');
    expect(onClose).not.toHaveBeenCalled();
  });
});
