import { JobStatus } from 'src/enum.js';
import { UserService } from 'src/services/user.service.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

// Deactivate instead of delete (2026-12-19): the fork's `UserDeleteCheck`, beside upstream's
// user.service.spec.ts (which keeps the UserDelete handler's own tests).
describe(`${UserService.name} — handleUserDeleteCheck (no purge)`, () => {
  let sut: UserService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(UserService));
  });

  it('never queues a UserDelete job, even for accounts deactivated long ago', async () => {
    mocks.user.getDeletedAfter.mockResolvedValue([{ id: 'user-1' }]);

    await expect(sut.handleUserDeleteCheck()).resolves.toBe(JobStatus.Success);

    expect(mocks.user.getDeletedAfter).not.toHaveBeenCalled();
    expect(mocks.job.queueAll).not.toHaveBeenCalled();
    expect(mocks.job.queue).not.toHaveBeenCalled();
  });
});
