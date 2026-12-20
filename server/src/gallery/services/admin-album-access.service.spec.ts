import { BadRequestException } from '@nestjs/common';
import { AlbumUserRole } from 'src/enum.js';
import { AdminAlbumAccessService } from 'src/gallery/services/admin-album-access.service.js';
import { AlbumFactory } from 'test/factories/album.factory.js';
import { authStub } from 'test/fixtures/auth.stub.js';
import { userStub } from 'test/fixtures/user.stub.js';
import { getForAlbum } from 'test/mappers.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

// Admin album access (2026-12-20): the admin user record's album list — list, set role, remove.
// Every write goes through the stock AlbumUserRepository (the same album_user rows the album
// Options dialog edits); the "last owner" guard matches AlbumService.
describe(AdminAlbumAccessService.name, () => {
  let sut: AdminAlbumAccessService;
  let mocks: ServiceMocks;
  const userId = userStub.user1.id;
  let album: ReturnType<typeof AlbumFactory.create>;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(AdminAlbumAccessService));
    album = AlbumFactory.create();
    mocks.user.get.mockResolvedValue(userStub.user1);
    mocks.album.getById.mockResolvedValue(getForAlbum(album));
    mocks.adminAlbumAccess.getMembership.mockResolvedValue(undefined);
    mocks.adminAlbumAccess.countOwners.mockResolvedValue(1);
    mocks.albumUser.create.mockResolvedValue({ albumId: album.id, userId, role: AlbumUserRole.Editor });
    mocks.event.emit.mockResolvedValue();
  });

  describe('list', () => {
    it('returns every live album with the role, or null where the user has no access', async () => {
      mocks.adminAlbumAccess.listAlbumsForUser.mockResolvedValue([
        { albumId: album.id, albumName: album.albumName, role: AlbumUserRole.Editor },
        { albumId: '00000000-0000-4000-8000-000000000022', albumName: 'Other', role: null },
      ]);

      await expect(sut.list(authStub.admin, userId)).resolves.toEqual([
        { albumId: album.id, albumName: album.albumName, role: AlbumUserRole.Editor },
        { albumId: '00000000-0000-4000-8000-000000000022', albumName: 'Other', role: null },
      ]);
      expect(mocks.adminAlbumAccess.listAlbumsForUser).toHaveBeenCalledWith(userId);
    });

    it('refuses an unknown user', async () => {
      mocks.user.get.mockResolvedValue(undefined);

      await expect(sut.list(authStub.admin, userId)).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.adminAlbumAccess.listAlbumsForUser).not.toHaveBeenCalled();
    });
  });

  describe('listAll', () => {
    it('lists every live album for the create-user picker', async () => {
      mocks.adminAlbumAccess.listAllAlbums.mockResolvedValue([{ albumId: album.id, albumName: album.albumName }]);

      await expect(sut.listAll(authStub.admin)).resolves.toEqual([{ albumId: album.id, albumName: album.albumName }]);
    });
  });

  describe('setRole', () => {
    it('adds a member and announces the invite, with the default role Editor', async () => {
      await expect(sut.setRole(authStub.admin, userId, album.id, {})).resolves.toEqual({
        albumId: album.id,
        albumName: album.albumName,
        role: AlbumUserRole.Editor,
      });

      expect(mocks.albumUser.create).toHaveBeenCalledWith({ albumId: album.id, userId, role: AlbumUserRole.Editor });
      expect(mocks.event.emit).toHaveBeenCalledWith('AlbumInvite', {
        id: album.id,
        userId,
        senderName: authStub.admin.user.name,
      });
    });

    it('allows a second owner (several owners per album)', async () => {
      await sut.setRole(authStub.admin, userId, album.id, { role: AlbumUserRole.Owner });

      expect(mocks.albumUser.create).toHaveBeenCalledWith({ albumId: album.id, userId, role: AlbumUserRole.Owner });
      expect(mocks.adminAlbumAccess.countOwners).not.toHaveBeenCalled();
    });

    it("changes an existing member's role without an invite", async () => {
      mocks.adminAlbumAccess.getMembership.mockResolvedValue({ role: AlbumUserRole.Editor });
      mocks.albumUser.update.mockResolvedValue();

      await sut.setRole(authStub.admin, userId, album.id, { role: AlbumUserRole.Viewer });

      expect(mocks.albumUser.update).toHaveBeenCalledWith(
        { albumId: album.id, userId },
        { role: AlbumUserRole.Viewer },
      );
      expect(mocks.albumUser.create).not.toHaveBeenCalled();
      expect(mocks.event.emit).not.toHaveBeenCalled();
    });

    it('keeps the same role without a write', async () => {
      mocks.adminAlbumAccess.getMembership.mockResolvedValue({ role: AlbumUserRole.Editor });

      await sut.setRole(authStub.admin, userId, album.id, { role: AlbumUserRole.Editor });

      expect(mocks.albumUser.update).not.toHaveBeenCalled();
      expect(mocks.albumUser.create).not.toHaveBeenCalled();
    });

    it('refuses to demote the last owner', async () => {
      mocks.adminAlbumAccess.getMembership.mockResolvedValue({ role: AlbumUserRole.Owner });
      mocks.adminAlbumAccess.countOwners.mockResolvedValue(1);

      await expect(
        sut.setRole(authStub.admin, userId, album.id, { role: AlbumUserRole.Editor }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumUser.update).not.toHaveBeenCalled();
    });

    it('demotes an owner when another owner remains', async () => {
      mocks.adminAlbumAccess.getMembership.mockResolvedValue({ role: AlbumUserRole.Owner });
      mocks.adminAlbumAccess.countOwners.mockResolvedValue(2);
      mocks.albumUser.update.mockResolvedValue();

      await sut.setRole(authStub.admin, userId, album.id, { role: AlbumUserRole.Editor });

      expect(mocks.albumUser.update).toHaveBeenCalledWith(
        { albumId: album.id, userId },
        { role: AlbumUserRole.Editor },
      );
    });

    it('refuses an unknown album', async () => {
      mocks.album.getById.mockResolvedValue(undefined);

      await expect(
        sut.setRole(authStub.admin, userId, album.id, { role: AlbumUserRole.Editor }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumUser.create).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it("removes a member's access", async () => {
      mocks.adminAlbumAccess.getMembership.mockResolvedValue({ role: AlbumUserRole.Viewer });
      mocks.albumUser.delete.mockResolvedValue();

      await sut.remove(authStub.admin, userId, album.id);

      expect(mocks.albumUser.delete).toHaveBeenCalledWith({ albumId: album.id, userId });
    });

    it('refuses a user who has no access to the album', async () => {
      await expect(sut.remove(authStub.admin, userId, album.id)).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumUser.delete).not.toHaveBeenCalled();
    });

    it('refuses to remove the last owner', async () => {
      mocks.adminAlbumAccess.getMembership.mockResolvedValue({ role: AlbumUserRole.Owner });
      mocks.adminAlbumAccess.countOwners.mockResolvedValue(1);

      await expect(sut.remove(authStub.admin, userId, album.id)).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.albumUser.delete).not.toHaveBeenCalled();
    });

    it('removes an owner when another owner remains', async () => {
      mocks.adminAlbumAccess.getMembership.mockResolvedValue({ role: AlbumUserRole.Owner });
      mocks.adminAlbumAccess.countOwners.mockResolvedValue(2);
      mocks.albumUser.delete.mockResolvedValue();

      await sut.remove(authStub.admin, userId, album.id);

      expect(mocks.albumUser.delete).toHaveBeenCalledWith({ albumId: album.id, userId });
    });
  });
});
