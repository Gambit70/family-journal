import { BadRequestException } from '@nestjs/common';
import { UserStatus } from 'src/enum.js';
import { UserAdminService } from 'src/services/user-admin.service.js';
import { authStub } from 'test/fixtures/auth.stub.js';
import { userStub } from 'test/fixtures/user.stub.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

// Deactivate instead of delete (2026-12-19): the fork's rules for `DELETE /admin/users/:id`, beside
// upstream's user-admin.service.spec.ts (which keeps the plain deactivate test).
describe(`${UserAdminService.name} — deactivate instead of delete`, () => {
  let sut: UserAdminService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(UserAdminService));
    mocks.user.get.mockResolvedValue(userStub.user1);
    mocks.user.update.mockResolvedValue(userStub.user1);
  });

  it('deactivates the user: deleted state, no job queued, their albums are left alone', async () => {
    await sut.delete(authStub.admin, userStub.user1.id, {});

    expect(mocks.user.update).toHaveBeenCalledWith(userStub.user1.id, {
      status: UserStatus.Deleted,
      deletedAt: expect.any(Date),
    });
    expect(mocks.job.queue).not.toHaveBeenCalled();
    expect(mocks.album.softDeleteAll).not.toHaveBeenCalled();
    expect(mocks.event.emit).toHaveBeenCalledWith('UserTrash', userStub.user1);
  });

  it('ignores a force delete: the account is still only deactivated', async () => {
    await sut.delete(authStub.admin, userStub.user1.id, { force: true });

    expect(mocks.user.update).toHaveBeenCalledWith(userStub.user1.id, {
      status: UserStatus.Deleted,
      deletedAt: expect.any(Date),
    });
    expect(mocks.job.queue).not.toHaveBeenCalled();
    expect(mocks.logger.warn).toHaveBeenCalledWith(expect.stringContaining('force delete'));
  });

  it('refuses to deactivate the only owner of an album, naming the album', async () => {
    mocks.userDeactivation.getSoleOwnedAlbums.mockResolvedValue([{ id: 'album-1', albumName: 'Naomi & Gemma' }]);

    await expect(sut.delete(authStub.admin, userStub.user1.id, {})).rejects.toBeInstanceOf(BadRequestException);
    await expect(sut.delete(authStub.admin, userStub.user1.id, {})).rejects.toThrow('"Naomi & Gemma"');
    expect(mocks.userDeactivation.getSoleOwnedAlbums).toHaveBeenCalledWith(userStub.user1.id);
    expect(mocks.user.update).not.toHaveBeenCalled();
    expect(mocks.event.emit).not.toHaveBeenCalled();
  });

  it('lists every sole-owned album in the refusal', async () => {
    mocks.userDeactivation.getSoleOwnedAlbums.mockResolvedValue([
      { id: 'album-1', albumName: 'One' },
      { id: 'album-2', albumName: 'Two' },
    ]);

    await expect(sut.delete(authStub.admin, userStub.user1.id, {})).rejects.toThrow('"One", "Two"');
  });
});
