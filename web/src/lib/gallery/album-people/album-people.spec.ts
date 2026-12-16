import {
  albumPeopleQueryKey,
  getAlbumPeopleQuery,
  invalidateAlbumPeople,
  refreshMemoryPeople,
  saveMemoryPeople,
} from '#lib/gallery/album-people/album-people.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { invalidateAlbum } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import * as sdk from '@immich/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@immich/sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@immich/sdk')>()),
  getAlbumPeople: vi.fn(),
  getAssetInfo: vi.fn(),
  setAssetPeople: vi.fn(),
}));

vi.mock('#lib/queries/client.ts', () => ({ queryClient: { invalidateQueries: vi.fn() } }));
vi.mock('#lib/queries/album.query.ts', () => ({ invalidateAlbum: vi.fn().mockResolvedValue(undefined) }));
vi.mock('#lib/managers/event-manager.svelte.ts', () => ({ eventManager: { emit: vi.fn() } }));

const sdkMock = vi.mocked(sdk);
const albumId = '00000000-0000-4000-8000-000000000001';
const assetId = '00000000-0000-4000-8000-000000000002';
const personId = '00000000-0000-4000-8000-000000000003';

describe('album people helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keys the album people query under the album', () => {
    expect(albumPeopleQueryKey(albumId)).toEqual(['album', albumId, 'people']);
    expect(getAlbumPeopleQuery(albumId).queryKey).toEqual(['album', albumId, 'people']);
  });

  it('replaces the tags, then refreshes the asset into the open viewer', async () => {
    const tagged = [{ id: personId, name: 'Alex' }];
    sdkMock.setAssetPeople.mockResolvedValueOnce(tagged);
    sdkMock.getAssetInfo.mockResolvedValueOnce({ id: assetId } as never);

    const result = await saveMemoryPeople(assetId, [personId]);

    expect(result).toEqual(tagged);
    expect(sdkMock.setAssetPeople).toHaveBeenCalledWith({
      id: assetId,
      setAssetPeopleDto: { personIds: [personId] },
    });
    expect(sdkMock.getAssetInfo).toHaveBeenCalledWith({ id: assetId });
    expect(eventManager.emit).toHaveBeenCalledWith('AssetUpdate', { id: assetId });
  });

  it('does not emit when the save itself fails', async () => {
    sdkMock.setAssetPeople.mockRejectedValueOnce(new Error('boom'));

    await expect(saveMemoryPeople(assetId, [])).rejects.toThrow('boom');
    expect(sdkMock.getAssetInfo).not.toHaveBeenCalled();
    expect(eventManager.emit).not.toHaveBeenCalled();
  });

  it('re-reads the asset when refreshing the tags', async () => {
    sdkMock.getAssetInfo.mockResolvedValueOnce({ id: assetId, taggedPeople: [] } as never);

    await refreshMemoryPeople(assetId);

    expect(eventManager.emit).toHaveBeenCalledWith('AssetUpdate', { id: assetId, taggedPeople: [] });
  });

  it('invalidates the album people query and the album after a list change', async () => {
    await invalidateAlbumPeople(albumId);

    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['album', albumId, 'people'] });
    expect(invalidateAlbum).toHaveBeenCalledWith(albumId);
  });
});
