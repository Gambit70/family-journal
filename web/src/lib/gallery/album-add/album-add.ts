import TagPeopleModal from '#lib/gallery/album-people/TagPeopleModal.svelte';
import NoteComposer from '#lib/gallery/note/NoteComposer.svelte';
import { openFileUploadDialog } from '#lib/utils/file-uploader.ts';
import type { AlbumResponseDto } from '@immich/sdk';
import { modalManager } from '@immich/ui';

// Album-only add flows (album-people-plan-2026-12-16, Phase D). Uploads always land in an album
// (owner decision: the web has no library-only upload), so on an album page the nav Upload button
// becomes the album "Add" menu: photos or videos into this album, and the note composer.

/**
"Photos or videos": upload device files straight into the album, then — POST-upload prompt, decided
at build time rather than a pre-step — offer the album's people picker for the new memories. The
prompt is skipped when the file dialog returned nothing, and when the album has no people list yet
(nothing to pick; the server omits an empty `people`, so undefined means none).
*/
export const uploadPhotosToAlbum = async (album: AlbumResponseDto): Promise<void> => {
  const assetIds = await openFileUploadDialog({ albumId: album.id });
  if (assetIds.length === 0 || (album.people ?? []).length === 0) {
    return;
  }
  await modalManager.show(TagPeopleModal, { album, assetIds });
};

/** "Write a note": the note composer modal (note-asset-type plan Phase 5). */
export const openNoteComposer = (album: AlbumResponseDto): void => {
  void modalManager.show(NoteComposer, { album });
};
