import UploadReviewModal from '#lib/gallery/album-add/UploadReviewModal.svelte';
import { openNoteComposer, uploadPhotosToAlbum } from '#lib/gallery/album-add/album-add.ts';
import NoteComposer from '#lib/gallery/note/NoteComposer.svelte';
import { openFileUploadDialog } from '#lib/utils/file-uploader.ts';
import type { AlbumResponseDto } from '@immich/sdk';
import { modalManager } from '@immich/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/utils/file-uploader.ts', () => ({ openFileUploadDialog: vi.fn() }));

vi.mock('@immich/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@immich/ui')>();
  return { ...actual, modalManager: { ...actual.modalManager, show: vi.fn() } };
});

const albumWith = (people?: { id: string; name: string }[]) =>
  ({ id: 'album-1', albumName: 'Kids', albumUsers: [], people }) as unknown as AlbumResponseDto;

describe('album add flows (Phase D)', () => {
  beforeEach(() => {
    vi.mocked(openFileUploadDialog).mockReset();
    vi.mocked(modalManager.show).mockReset();
    vi.mocked(modalManager.show).mockResolvedValue(undefined as never);
  });

  it('uploads photos into the album, then opens the review list for the new memories', async () => {
    vi.mocked(openFileUploadDialog).mockResolvedValue(['asset-1', 'asset-2']);
    const album = albumWith([{ id: 'p1', name: 'Alex' }]);

    await uploadPhotosToAlbum(album);

    expect(openFileUploadDialog).toHaveBeenCalledWith({ albumId: 'album-1' });
    expect(modalManager.show).toHaveBeenCalledWith(UploadReviewModal, { album, assetIds: ['asset-1', 'asset-2'] });
  });

  it('opens the review list for captions alone when the album has no people list', async () => {
    vi.mocked(openFileUploadDialog).mockResolvedValue(['asset-1']);

    await uploadPhotosToAlbum(albumWith(undefined));

    expect(modalManager.show).toHaveBeenCalledWith(UploadReviewModal, {
      album: expect.objectContaining({ id: 'album-1' }),
      assetIds: ['asset-1'],
    });
  });

  it('skips the review list when nothing was uploaded', async () => {
    vi.mocked(openFileUploadDialog).mockResolvedValue([]);

    await uploadPhotosToAlbum(albumWith([{ id: 'p1', name: 'Alex' }]));

    expect(modalManager.show).not.toHaveBeenCalled();
  });

  it('opens the note composer for the album', () => {
    const album = albumWith();

    openNoteComposer(album);

    expect(modalManager.show).toHaveBeenCalledWith(NoteComposer, { album });
  });
});
