import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { openNoteComposer } from '#lib/gallery/album-add/album-add.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import { AlbumUserRole, type AlbumResponseDto } from '@immich/sdk';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

vi.mock('#lib/gallery/album-add/album-add.ts', () => ({
  uploadPhotosToAlbum: vi.fn(),
  openNoteComposer: vi.fn(),
}));

// The nav Add menu is for editors: isAlbumEditor reads the caller's role from the album.
vi.mock('#lib/managers/auth-manager.svelte.js', () => ({
  authManager: { authenticated: true, isSharedLink: false, user: { id: 'me' }, params: {} },
}));

// Loaded after the sdk mock (browser mode: a static import would link to the real SDK first).
let AlbumAddNavButton: typeof import('./AlbumAddNavButton.svelte').default;
beforeAll(async () => {
  AlbumAddNavButton = (await import('./AlbumAddNavButton.svelte')).default;
});

const albumWith = (role: AlbumUserRole | 'owner') =>
  ({
    id: 'album-1',
    albumName: 'Kids',
    albumUsers:
      role === 'owner'
        ? [{ user: { id: 'me', name: 'Me' }, role: AlbumUserRole.Owner }]
        : [
            { user: { id: 'owner-1', name: 'Owner' }, role: AlbumUserRole.Owner },
            { user: { id: 'me', name: 'Me' }, role },
          ],
  }) as unknown as AlbumResponseDto;

describe('AlbumAddNavButton (calendar page nav bar)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sdkMock.getAlbumInfo.mockReset();
  });

  it('shows the Add menu to an album owner', async () => {
    sdkMock.getAlbumInfo.mockResolvedValue(albumWith('owner'));

    await renderWithTooltips(AlbumAddNavButton, { albumId: 'album-1' });

    await expect.element(page.getByTestId('album-add-button')).toBeInTheDocument();
  });

  it('shows the Add menu to an album editor', async () => {
    sdkMock.getAlbumInfo.mockResolvedValue(albumWith(AlbumUserRole.Editor));

    await renderWithTooltips(AlbumAddNavButton, { albumId: 'album-1' });

    await expect.element(page.getByTestId('album-add-button')).toBeInTheDocument();
  });

  it('renders nothing to a viewer', async () => {
    sdkMock.getAlbumInfo.mockResolvedValue(albumWith(AlbumUserRole.Viewer));

    await renderWithTooltips(AlbumAddNavButton, { albumId: 'album-1' });

    await expect.element(page.getByTestId('album-add-button')).not.toBeInTheDocument();
    await expect.element(page.getByTestId('album-add-button-small')).not.toBeInTheDocument();
  });

  it('opens the menu with both entries and starts the note composer', async () => {
    sdkMock.getAlbumInfo.mockResolvedValue(albumWith('owner'));

    await renderWithTooltips(AlbumAddNavButton, { albumId: 'album-1' });
    await userEvent.click(page.getByTestId('album-add-button'));

    await expect.element(page.getByRole('menuitem', { name: 'album_add_photos_or_videos' })).toBeInTheDocument();
    await userEvent.click(page.getByRole('menuitem', { name: 'album_add_write_note' }));

    expect(openNoteComposer).toHaveBeenCalledWith(expect.objectContaining({ id: 'album-1' }));
  });
});
