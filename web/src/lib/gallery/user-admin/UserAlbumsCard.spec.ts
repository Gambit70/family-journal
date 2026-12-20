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
let UserAlbumsCard: typeof import('./UserAlbumsCard.svelte').default;
beforeAll(async () => {
  UserAlbumsCard = (await import('./UserAlbumsCard.svelte')).default;
});

const album = (albumId: string, albumName: string, role: AlbumUserRole | null) => ({ albumId, albumName, role });

// The @immich/ui select trigger is a button with aria-haspopup (no combobox role); its options are
// role="option", named by the label.
const openRoleSelect = async () => {
  await userEvent.click(page.getByTestId('user-albums-row').getByRole('button'));
};

describe('UserAlbumsCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient.clear();
    sdkMock.getAdminUserAlbums.mockResolvedValue([
      album('a1', 'Naomi & Gemma', AlbumUserRole.Editor),
      album('a2', 'Other family', null),
    ]);
    sdkMock.setAdminUserAlbum.mockResolvedValue(album('a1', 'Naomi & Gemma', AlbumUserRole.Owner));
    sdkMock.removeAdminUserAlbum.mockResolvedValue(undefined as never);
  });

  it('lists the albums the user can open, not the ones they cannot', async () => {
    await renderWithTooltips(UserAlbumsCard, { userId: 'user-1' });

    await expect.element(page.getByTestId('user-albums-list')).toBeInTheDocument();
    await expect.element(page.getByTestId('user-albums-name').nth(0)).toHaveTextContent('Naomi & Gemma');
    await expect.element(page.getByTestId('user-albums-name')).toHaveLength(1);
    expect(sdkMock.getAdminUserAlbums).toHaveBeenCalledWith({ id: 'user-1' }, expect.anything());
  });

  it('says so when the user has no album access yet', async () => {
    sdkMock.getAdminUserAlbums.mockResolvedValue([album('a1', 'Naomi & Gemma', null)]);

    await renderWithTooltips(UserAlbumsCard, { userId: 'user-1' });

    await expect.element(page.getByTestId('user-albums-empty')).toHaveTextContent('admin_user_albums_empty');
  });

  it('changes the role from the row select', async () => {
    await renderWithTooltips(UserAlbumsCard, { userId: 'user-1' });

    await openRoleSelect();
    await userEvent.click(page.getByRole('option', { name: 'owner' }));

    await vi.waitFor(() =>
      expect(sdkMock.setAdminUserAlbum).toHaveBeenCalledWith({
        id: 'user-1',
        albumId: 'a1',
        setAdminUserAlbumDto: { role: AlbumUserRole.Owner },
      }),
    );
    // The list is re-read after the change.
    await vi.waitFor(() => expect(sdkMock.getAdminUserAlbums).toHaveBeenCalledTimes(2));
  });

  it('removes the access when Remove user is picked', async () => {
    await renderWithTooltips(UserAlbumsCard, { userId: 'user-1' });

    await openRoleSelect();
    await userEvent.click(page.getByRole('option', { name: 'remove_user' }));

    await vi.waitFor(() => expect(sdkMock.removeAdminUserAlbum).toHaveBeenCalledWith({ id: 'user-1', albumId: 'a1' }));
    expect(sdkMock.setAdminUserAlbum).not.toHaveBeenCalled();
  });

  it('shows the failure and keeps the row when the server refuses', async () => {
    sdkMock.setAdminUserAlbum.mockRejectedValue(new Error('Cannot remove the last album owner'));

    await renderWithTooltips(UserAlbumsCard, { userId: 'user-1' });

    await openRoleSelect();
    await userEvent.click(page.getByRole('option', { name: 'owner' }));

    await expect.element(page.getByTestId('user-albums-failure')).toHaveTextContent('admin_user_albums_failed');
    await expect.element(page.getByTestId('user-albums-name').nth(0)).toHaveTextContent('Naomi & Gemma');
  });
});
