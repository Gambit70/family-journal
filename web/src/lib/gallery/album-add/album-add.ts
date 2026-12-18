import UploadReviewModal from '#lib/gallery/album-add/UploadReviewModal.svelte';
import NoteComposer from '#lib/gallery/note/NoteComposer.svelte';
import { openFileUploadDialog } from '#lib/utils/file-uploader.ts';
import type { AlbumResponseDto } from '@immich/sdk';
import { modalManager } from '@immich/ui';

// Album-only add flows (album-people-plan-2026-12-16, Phase D; review list Phase E). Uploads always
// land in an album (owner decision: the web has no library-only upload), so on an album page the
// nav Upload button becomes the album "Add" menu: photos or videos into this album, and the note
// composer.

/**
"Photos or videos": upload device files straight into the album, then — POST-upload, so each row
carries the real date and asset id — open the review list: every new memory gets its own caption and
people checkboxes. The review opens for any upload that landed something; an album with no people
list gets captions only. ONE list per memory, not the Phase D prompt that tagged the whole upload at
once (owner feedback after trying Phase D).
*/
export const uploadPhotosToAlbum = async (album: AlbumResponseDto): Promise<void> => {
  const assetIds = await openFileUploadDialog({ albumId: album.id });
  if (assetIds.length === 0) {
    return;
  }
  await modalManager.show(UploadReviewModal, { album, assetIds });
};

/** "Write a note": the note composer modal (note-asset-type plan Phase 5). */
export const openNoteComposer = (album: AlbumResponseDto): void => {
  void modalManager.show(NoteComposer, { album });
};
