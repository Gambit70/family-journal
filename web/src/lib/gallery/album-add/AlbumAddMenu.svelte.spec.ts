import AlbumAddMenu from '#lib/gallery/album-add/AlbumAddMenu.svelte';
import { openNoteComposer, uploadPhotosToAlbum } from '#lib/gallery/album-add/album-add.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import type { AlbumResponseDto } from '@immich/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

vi.mock('#lib/gallery/album-add/album-add.ts', () => ({
  uploadPhotosToAlbum: vi.fn(),
  openNoteComposer: vi.fn(),
}));

const album = { id: 'album-1', albumName: 'Kids', albumUsers: [] } as unknown as AlbumResponseDto;

describe('AlbumAddMenu (album timeline control bar)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // The @immich/ui menu is a real modal on document.body: every test closes it by picking an item
  // (closeOnSelect), otherwise the open menu's overlay blocks the next test's click.
  it('offers Photos or videos and Write a note, and uploads from "Photos or videos"', async () => {
    await renderWithTooltips(AlbumAddMenu, { album });

    await userEvent.click(page.getByTestId('album-add-menu'));

    await expect.element(page.getByRole('menuitem', { name: 'album_add_photos_or_videos' })).toBeInTheDocument();
    await expect.element(page.getByRole('menuitem', { name: 'album_add_write_note' })).toBeInTheDocument();

    await userEvent.click(page.getByRole('menuitem', { name: 'album_add_photos_or_videos' }));

    expect(uploadPhotosToAlbum).toHaveBeenCalledWith(album);
  });

  it('opens the note composer from "Write a note"', async () => {
    await renderWithTooltips(AlbumAddMenu, { album });

    await userEvent.click(page.getByTestId('album-add-menu'));
    await userEvent.click(page.getByRole('menuitem', { name: 'album_add_write_note' }));

    expect(openNoteComposer).toHaveBeenCalledWith(album);
  });
});
