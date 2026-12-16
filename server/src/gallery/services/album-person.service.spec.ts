import { BadRequestException } from '@nestjs/common';
import { AlbumPersonService } from 'src/gallery/services/album-person.service.js';
import { AuthFactory } from 'test/factories/auth.factory.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

const albumId = '00000000-0000-4000-8000-000000000001';
const otherAlbumId = '00000000-0000-4000-8000-000000000002';
const assetId = '00000000-0000-4000-8000-000000000003';
const personId = '00000000-0000-4000-8000-000000000004';
const otherPersonId = '00000000-0000-4000-8000-000000000005';

describe(AlbumPersonService.name, () => {
  let sut: AlbumPersonService;
  let mocks: ServiceMocks;
  const auth = AuthFactory.create();

  // requireAccess(AlbumRead) / checkAccess(AlbumAssetCreate) both read through the album grant pair.
  const allowAlbum = (allowed: string[], editor: string[] = allowed) => {
    mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set(allowed));
    mocks.access.album.checkSharedAlbumAccess.mockResolvedValue(new Set(editor));
  };

  beforeEach(() => {
    ({ sut, mocks } = newTestService(AlbumPersonService));
    allowAlbum([albumId]);
    mocks.albumPerson.getByAlbumId.mockResolvedValue([]);
    mocks.albumPerson.getByAssetId.mockResolvedValue([]);
    mocks.albumPerson.getByIds.mockResolvedValue([]);
    mocks.albumPerson.getAlbumIdsForAsset.mockResolvedValue([{ albumId }]);
  });

  describe('list', () => {
    it('returns the album people mapped to {id, name}', async () => {
      mocks.albumPerson.getByAlbumId.mockResolvedValue([{ id: personId, name: 'Alex' }]);

      await expect(sut.list(auth, albumId)).resolves.toEqual([{ id: personId, name: 'Alex' }]);
      expect(mocks.albumPerson.getByAlbumId).toHaveBeenCalledWith(albumId);
    });

    it('refuses an album the caller cannot read', async () => {
      allowAlbum([]);

      await expect(sut.list(auth, albumId)).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumPerson.getByAlbumId).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    it('adds a name for an album owner', async () => {
      mocks.albumPerson.create.mockResolvedValue({ id: personId, name: 'Alex' });

      await expect(sut.create(auth, albumId, { name: 'Alex' })).resolves.toEqual({ id: personId, name: 'Alex' });
      expect(mocks.albumPerson.create).toHaveBeenCalledWith(albumId, 'Alex');
    });

    it('is owner-only: an editor without ownership is refused', async () => {
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set());

      await expect(sut.create(auth, albumId, { name: 'Alex' })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumPerson.create).not.toHaveBeenCalled();
    });

    it('rejects a name already in the album, case-insensitively', async () => {
      mocks.albumPerson.getByAlbumId.mockResolvedValue([{ id: personId, name: 'Alex' }]);

      await expect(sut.create(auth, albumId, { name: 'ALEX' })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumPerson.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('renames a person for an album owner', async () => {
      mocks.albumPerson.getById.mockResolvedValue({ id: personId, name: 'Alex' });
      mocks.albumPerson.getByAlbumId.mockResolvedValue([{ id: personId, name: 'Alex' }]);

      await expect(sut.update(auth, albumId, personId, { name: 'Alexa' })).resolves.toEqual({
        id: personId,
        name: 'Alexa',
      });
      expect(mocks.albumPerson.update).toHaveBeenCalledWith(personId, 'Alexa');
    });

    it('keeps the same name without a write', async () => {
      mocks.albumPerson.getById.mockResolvedValue({ id: personId, name: 'Alex' });
      mocks.albumPerson.getByAlbumId.mockResolvedValue([{ id: personId, name: 'Alex' }]);

      await expect(sut.update(auth, albumId, personId, { name: 'Alex' })).resolves.toEqual({
        id: personId,
        name: 'Alex',
      });
      expect(mocks.albumPerson.getByAlbumId).not.toHaveBeenCalled();
      expect(mocks.albumPerson.update).not.toHaveBeenCalled();
    });

    it('rejects a name used by another person in the album', async () => {
      mocks.albumPerson.getById.mockResolvedValue({ id: personId, name: 'Alex' });
      mocks.albumPerson.getByAlbumId.mockResolvedValue([
        { id: personId, name: 'Alex' },
        { id: otherPersonId, name: 'Sam' },
      ]);

      await expect(sut.update(auth, albumId, personId, { name: 'sam' })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumPerson.update).not.toHaveBeenCalled();
    });

    it('treats a person of another album as not found', async () => {
      mocks.albumPerson.getById.mockResolvedValue(undefined);

      await expect(sut.update(auth, albumId, otherPersonId, { name: 'Alex' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(mocks.albumPerson.update).not.toHaveBeenCalled();
    });

    it('is owner-only', async () => {
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set());

      await expect(sut.update(auth, albumId, personId, { name: 'Alex' })).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('remove', () => {
    it('removes the person (tags go by cascade) for an album owner', async () => {
      mocks.albumPerson.getById.mockResolvedValue({ id: personId, name: 'Alex' });

      await sut.remove(auth, albumId, personId);

      expect(mocks.albumPerson.remove).toHaveBeenCalledWith(personId);
    });

    it('treats a person of another album as not found', async () => {
      mocks.albumPerson.getById.mockResolvedValue(undefined);

      await expect(sut.remove(auth, albumId, personId)).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumPerson.remove).not.toHaveBeenCalled();
    });

    it('is owner-only', async () => {
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set());

      await expect(sut.remove(auth, albumId, personId)).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumPerson.remove).not.toHaveBeenCalled();
    });
  });

  describe('setAssetPeople', () => {
    it('replaces the tags with the album people and returns the result', async () => {
      mocks.albumPerson.getByIds.mockResolvedValue([{ id: personId, name: 'Alex', albumId }]);
      mocks.albumPerson.getByAssetId.mockResolvedValue([{ id: personId, name: 'Alex' }]);

      await expect(sut.setAssetPeople(auth, assetId, { personIds: [personId, personId] })).resolves.toEqual([
        { id: personId, name: 'Alex' },
      ]);
      expect(mocks.albumPerson.setAssetPeople).toHaveBeenCalledWith(assetId, [personId]);
    });

    it('an empty list clears the tags without looking up people', async () => {
      await expect(sut.setAssetPeople(auth, assetId, { personIds: [] })).resolves.toEqual([]);
      expect(mocks.albumPerson.setAssetPeople).toHaveBeenCalledWith(assetId, []);
      expect(mocks.albumPerson.getByIds).not.toHaveBeenCalled();
    });

    it('refuses an asset that is in no album', async () => {
      mocks.albumPerson.getAlbumIdsForAsset.mockResolvedValue([]);

      await expect(sut.setAssetPeople(auth, assetId, { personIds: [] })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumPerson.setAssetPeople).not.toHaveBeenCalled();
    });

    it('refuses a caller who cannot add to any album holding the memory', async () => {
      allowAlbum([]);

      await expect(sut.setAssetPeople(auth, assetId, { personIds: [] })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumPerson.setAssetPeople).not.toHaveBeenCalled();
    });

    it('rejects a person from an album the memory is not in', async () => {
      mocks.albumPerson.getByIds.mockResolvedValue([{ id: personId, name: 'Alex', albumId: otherAlbumId }]);

      await expect(sut.setAssetPeople(auth, assetId, { personIds: [personId] })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(mocks.albumPerson.setAssetPeople).not.toHaveBeenCalled();
    });

    it('rejects a person from an album the caller cannot edit', async () => {
      // The memory is in both albums, but the caller is only an editor of `albumId`.
      mocks.albumPerson.getAlbumIdsForAsset.mockResolvedValue([{ albumId }, { albumId: otherAlbumId }]);
      mocks.access.album.checkOwnerAccess.mockImplementation((_userId, ids) =>
        Promise.resolve(new Set([...ids].filter((id) => id === albumId))),
      );
      mocks.access.album.checkSharedAlbumAccess.mockResolvedValue(new Set());
      mocks.albumPerson.getByIds.mockResolvedValue([{ id: personId, name: 'Alex', albumId: otherAlbumId }]);

      await expect(sut.setAssetPeople(auth, assetId, { personIds: [personId] })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(mocks.albumPerson.setAssetPeople).not.toHaveBeenCalled();
    });

    it('rejects an unknown person id', async () => {
      mocks.albumPerson.getByIds.mockResolvedValue([]);

      await expect(sut.setAssetPeople(auth, assetId, { personIds: [personId] })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });
});
