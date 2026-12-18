import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { invalidateAlbum } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { getAlbumPeople, getAssetInfo, setAssetPeople, type AlbumPersonResponseDto } from '@immich/sdk';
import { queryOptions } from '@tanstack/svelte-query';

// Album people (album-people-plan-2026-12-16): a per-album list of names and the tags a memory
// carries from that list. Shared query key and refresh helpers for the fork's album-people UI.

export const albumPeopleQueryKey = (albumId: string) => ['album', albumId, 'people'];

export const getAlbumPeopleQuery = (albumId: string) =>
  queryOptions({
    queryKey: albumPeopleQueryKey(albumId),
    queryFn: ({ signal }) => getAlbumPeople({ id: albumId }, { signal }),
  });

/** After the list changes: re-read the album's people and the album itself (album.people feeds pickers). */
export const invalidateAlbumPeople = (albumId: string) =>
  Promise.all([queryClient.invalidateQueries({ queryKey: albumPeopleQueryKey(albumId) }), invalidateAlbum(albumId)]);

/**
Re-read an asset after it changed (its album-people tags, or its caption) and push it into the open
viewer. `AssetUpdate` is how the asset viewer, the cached asset and the detail panel learn about a
change (the same route `refreshAssetPeople` takes after a space face edit).
*/
export const refreshMemory = async (assetId: string): Promise<void> => {
  const refreshed = await getAssetInfo({ id: assetId });
  eventManager.emit('AssetUpdate', refreshed);
};

/** Replace a memory's tags and refresh the open viewer with the result. */
export const saveMemoryPeople = async (assetId: string, personIds: string[]): Promise<AlbumPersonResponseDto[]> => {
  const people = await setAssetPeople({ id: assetId, setAssetPeopleDto: { personIds } });
  await refreshMemory(assetId);
  return people;
};
