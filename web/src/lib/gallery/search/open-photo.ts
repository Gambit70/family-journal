import { Route } from '#lib/route.ts';
import { getAllAlbums } from '@immich/sdk';
import { goto } from '$app/navigation';

/**
Album-scoped navigation (2026-12-21): the personal timeline is gone — `/photos/<assetId>` only
redirects to the album list — so a palette photo result opens in its album instead: the first
album the photo belongs to (`getAllAlbums({ assetId })`, the same lookup the detail panel's
"albums" list uses). A photo in no album (never produced by the UI) lands on the album list.
*/
export const openPhotoInAlbum = async (assetId: string): Promise<void> => {
  try {
    const albums = await getAllAlbums({ assetId });
    const album = albums[0];
    if (album) {
      await goto(Route.viewAlbumAsset({ albumId: album.id, assetId }));
      return;
    }
  } catch {
    // Lookup failed: fall through to the album list rather than leaving the palette dead.
  }
  await goto(Route.albums());
};
