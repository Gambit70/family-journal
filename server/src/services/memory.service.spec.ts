import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { defaults } from 'src/dtos/config.dto.js';
import { JobName, MemoryType, SystemMetadataKey, UserMetadataKey } from 'src/enum.js';
import { MemoryService } from 'src/services/memory.service.js';
import { OnThisDayData, RuleMemoryData } from 'src/types.js';
import { AssetFactory } from 'test/factories/asset.factory.js';
import { MemoryFactory } from 'test/factories/memory.factory.js';
import { getForMemory } from 'test/mappers.js';
import { factory, newUuid, newUuids } from 'test/small.factory.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

const stockAuth = (userId: string) => ({ ...factory.auth({ user: { id: userId } }), stockClient: true as const });
const legacyAppAuth = (userId: string) => ({
  ...factory.auth({ user: { id: userId } }),
  legacyGalleryApp: true as const,
});

describe(MemoryService.name, () => {
  let sut: MemoryService;
  let mocks: ServiceMocks;

  const nothingHidden = { hiddenSpaceIds: [], hiddenAlbumIds: [], hiddenAlbumSpacePairs: [], hiddenLibraryIds: [] };

  beforeEach(() => {
    ({ sut, mocks } = newTestService(MemoryService));
    mocks.memory.search.mockResolvedValue([]);
    mocks.memory.searchAccessible.mockResolvedValue([]);
    mocks.user.getMetadata.mockResolvedValue([]);
    // #1041: memory reads resolve the viewer's scope; default to "nothing hidden, no visible spaces".
    vi.spyOn(sut, 'resolveViewerScope').mockResolvedValue({ hiddenScope: nothingHidden, visibleSpaceIds: [] });
  });

  it('should be defined', () => {
    expect(sut).toBeDefined();
  });

  describe('onMemoryCleanup', () => {
    it('should clean up memories using configured retention days', async () => {
      mocks.systemMetadata.get.mockResolvedValue({ memories: { retentionDays: 0 } });
      mocks.memory.cleanup.mockResolvedValue([]);

      await sut.onMemoriesCleanup();

      expect(mocks.memory.cleanup).toHaveBeenCalledWith(0);
    });

    it('should clean up memories using default retention days', async () => {
      mocks.systemMetadata.get.mockResolvedValue({});
      mocks.memory.cleanup.mockResolvedValue([]);

      await sut.onMemoriesCleanup();

      expect(mocks.memory.cleanup).toHaveBeenCalledWith(defaults.memories.retentionDays);
    });
  });

  // Album memories rebuild, stage A2 (album-memories-plan-2026-12-26): on-this-day is generated per ALBUM —
  // the live albums holding at least one `album_asset` row, each stamped with the album and its first owner.
  describe('onMemoriesCreate', () => {
    const [albumId, ownerId] = newUuids();

    it('should generate on-this-day memories per album instead of per user', async () => {
      mocks.album.getMemoryGenerationTargets.mockResolvedValue([{ albumId, ownerId }]);
      mocks.systemMetadata.get.mockResolvedValue(null);
      mocks.asset.getByDayOfYearForAlbum.mockResolvedValue([]);

      await sut.onMemoriesCreate();

      expect(mocks.album.getMemoryGenerationTargets).toHaveBeenCalled();
      expect(mocks.asset.getByDayOfYearForAlbum).toHaveBeenCalledWith(albumId, expect.anything());
      expect(mocks.user.getList).not.toHaveBeenCalled();
      expect(mocks.systemMetadata.set).toHaveBeenCalled();
    });

    it('should skip dates that have already been processed', async () => {
      mocks.album.getMemoryGenerationTargets.mockResolvedValue([{ albumId, ownerId }]);
      // Set lastOnThisDayDate to far in the future so all dates are skipped
      mocks.systemMetadata.get.mockResolvedValue({
        lastOnThisDayDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      });

      await sut.onMemoriesCreate();

      // Should not create any memories since all dates were already processed
      expect(mocks.asset.getByDayOfYearForAlbum).not.toHaveBeenCalled();
    });

    it('should write an album-scoped on-this-day memory for the album assets of that day', async () => {
      const asset = AssetFactory.create({ ownerId });
      mocks.album.getMemoryGenerationTargets.mockResolvedValue([{ albumId, ownerId }]);
      mocks.systemMetadata.get.mockResolvedValue(null);
      mocks.asset.getByDayOfYearForAlbum.mockResolvedValue([{ year: 2023, assets: [asset] }] as any);
      mocks.memory.create.mockResolvedValue(MemoryFactory.create({ albumId, ownerId }) as any);

      await sut.onMemoriesCreate();

      expect(mocks.memory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          albumId,
          ownerId,
          type: MemoryType.OnThisDay,
          data: { year: 2023 },
        }),
        new Set([asset.id]),
      );
    });

    it('should handle errors during memory creation gracefully', async () => {
      mocks.album.getMemoryGenerationTargets.mockResolvedValue([{ albumId, ownerId }]);
      mocks.systemMetadata.get.mockResolvedValue(null);
      mocks.asset.getByDayOfYearForAlbum.mockRejectedValue(new Error('Database error'));

      // Should not throw; errors are caught internally
      await sut.onMemoriesCreate();

      // Should still update system metadata even on error
      expect(mocks.systemMetadata.set).toHaveBeenCalled();
    });

    it('should queue the rule-memory job once on-this-day generation is done', async () => {
      mocks.album.getMemoryGenerationTargets.mockResolvedValue([{ albumId, ownerId }]);
      mocks.systemMetadata.get.mockResolvedValue(null);
      mocks.asset.getByDayOfYearForAlbum.mockResolvedValue([]);

      await sut.onMemoriesCreate();

      expect(mocks.job.queue).toHaveBeenCalledWith({ name: JobName.MemoryRuleGenerate });
      expect(mocks.job.queue.mock.invocationCallOrder[0]).toBeGreaterThan(
        Math.max(...mocks.systemMetadata.set.mock.invocationCallOrder),
      );
      expect(mocks.memoryRuleAsset.getForOverlapReconcile).not.toHaveBeenCalled();
    });

    it('should skip on-this-day generation when an admin disabled that type globally', async () => {
      mocks.album.getMemoryGenerationTargets.mockResolvedValue([{ albumId, ownerId }]);
      mocks.systemMetadata.get.mockImplementation((key) =>
        Promise.resolve(
          key === SystemMetadataKey.SystemConfig ? { memories: { types: { on_this_day: false } } } : null,
        ),
      );

      await sut.onMemoriesCreate();

      expect(mocks.album.getMemoryGenerationTargets).not.toHaveBeenCalled();
      expect(mocks.asset.getByDayOfYearForAlbum).not.toHaveBeenCalled();
    });

    // Owner decision (2026-12-26): a user's memory-type toggles are visibility filters on the read path
    // (MemoryService.search), never a generation gate.
    it('should generate regardless of a user disabling the type', async () => {
      mocks.album.getMemoryGenerationTargets.mockResolvedValue([{ albumId, ownerId }]);
      mocks.systemMetadata.get.mockResolvedValue(null);
      mocks.asset.getByDayOfYearForAlbum.mockResolvedValue([]);

      await sut.onMemoriesCreate();

      expect(mocks.user.getMetadata).not.toHaveBeenCalled();
      expect(mocks.asset.getByDayOfYearForAlbum).toHaveBeenCalledWith(albumId, expect.anything());
    });

    // Owner decision 5 (2026-12-26): birthday memories are dropped from the album pass.
    it('should not generate birthday memories', async () => {
      mocks.album.getMemoryGenerationTargets.mockResolvedValue([{ albumId, ownerId }]);
      mocks.systemMetadata.get.mockResolvedValue(null);
      mocks.asset.getByDayOfYearForAlbum.mockResolvedValue([]);

      await sut.onMemoriesCreate();

      expect(mocks.person.forBirthdayMemories).not.toHaveBeenCalled();
      expect(mocks.memory.create).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: MemoryType.Birthday }),
        expect.anything(),
      );
    });
  });

  describe('search', () => {
    it('should search memories with assets', async () => {
      const [userId] = newUuids();

      const asset = AssetFactory.create();
      const memory1 = MemoryFactory.from({ ownerId: userId }).asset(asset).build();
      const memory2 = MemoryFactory.create({ ownerId: userId });
      mocks.memory.searchAccessible.mockResolvedValue([getForMemory(memory1), getForMemory(memory2)]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));

      await expect(sut.search(factory.auth({ user: { id: userId } }), {})).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: memory1.id,
            assets: expect.arrayContaining([expect.objectContaining({ id: asset.id })]),
          }),
        ]),
      );
    });

    it('should map empty result', async () => {
      mocks.memory.searchAccessible.mockResolvedValue([]);
      await expect(sut.search(factory.auth(), {})).resolves.toEqual([]);
    });

    it('should pass search dto to repository', async () => {
      const auth = factory.auth();
      const dto = { type: MemoryType.OnThisDay, isSaved: true };
      mocks.memory.searchAccessible.mockResolvedValue([]);

      await sut.search(auth, dto);

      // #1041: the viewer's hidden scope (§6.2) and the visible spaces carrying §3's rescue arm.
      expect(sut.resolveViewerScope).toHaveBeenCalledWith(auth, 'memories');
      expect(mocks.memory.searchAccessible).toHaveBeenCalledWith(
        auth.user.id,
        dto,
        nothingHidden,
        [],
        [MemoryType.OnThisDay, MemoryType.Rule, MemoryType.Birthday],
      );
    });

    it('should only return assets the user can access', async () => {
      const [userId] = newUuids();
      const visibleAsset = AssetFactory.create();
      const hiddenAsset = AssetFactory.create();
      const memory = MemoryFactory.from({ ownerId: userId }).asset(visibleAsset).asset(hiddenAsset).build();
      mocks.memory.searchAccessible.mockResolvedValue([getForMemory(memory)]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([visibleAsset.id]));

      await expect(sut.search(factory.auth({ user: { id: userId } }), {})).resolves.toEqual([
        expect.objectContaining({
          id: memory.id,
          assets: [expect.objectContaining({ id: visibleAsset.id })],
        }),
      ]);
    });

    it('should expose server-owned title and subtitle for rule memories', async () => {
      const userId = newUuid();
      const asset = AssetFactory.create();
      const memory = MemoryFactory.from({
        ownerId: userId,
        type: MemoryType.Rule,
        data: {
          ruleId: 'birthday',
          dedupeKey: 'birthday:person-1:2026-04-23',
          title: 'Happy birthday, Alice',
          subtitle: 'Photos from different years',
        } satisfies RuleMemoryData,
      })
        .asset(asset)
        .build();

      mocks.memory.searchAccessible.mockResolvedValue([getForMemory(memory)]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));

      await expect(sut.search(factory.auth({ user: { id: userId } }), {})).resolves.toEqual([
        expect.objectContaining({
          id: memory.id,
          type: MemoryType.Rule,
          title: 'Happy birthday, Alice',
          subtitle: 'Photos from different years',
        }),
      ]);
    });

    // Owner decision 2026-12-28: on_this_day is an album memory with no personal switch, so a stale
    // `types.on_this_day: false` left in the user's preferences must not hide it.
    it('should keep an on-this-day memory when the user disabled that type', async () => {
      const userId = newUuid();
      const asset = AssetFactory.create();
      const memory = MemoryFactory.from({ ownerId: userId, type: MemoryType.OnThisDay, data: { year: 2020 } })
        .asset(asset)
        .build();
      mocks.memory.searchAccessible.mockResolvedValue([getForMemory(memory)]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
      mocks.user.getMetadata.mockResolvedValue([
        { key: UserMetadataKey.Preferences, value: { memories: { types: { on_this_day: false } } } },
      ]);

      await expect(sut.search(factory.auth({ user: { id: userId } }), {})).resolves.toEqual([
        expect.objectContaining({ id: memory.id }),
      ]);
    });

    it('should return an on-this-day memory when the type is enabled', async () => {
      const userId = newUuid();
      const asset = AssetFactory.create();
      const memory = MemoryFactory.from({ ownerId: userId, type: MemoryType.OnThisDay, data: { year: 2020 } })
        .asset(asset)
        .build();
      mocks.memory.searchAccessible.mockResolvedValue([getForMemory(memory)]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));

      await expect(sut.search(factory.auth({ user: { id: userId } }), {})).resolves.toEqual([
        expect.objectContaining({ id: memory.id }),
      ]);
    });

    it('should hide a rule memory when the user disabled its type', async () => {
      const userId = newUuid();
      const asset = AssetFactory.create();
      const memory = MemoryFactory.from({
        ownerId: userId,
        type: MemoryType.Rule,
        data: { ruleId: 'season_recap', dedupeKey: 'k', title: 'Summer' } satisfies RuleMemoryData,
      })
        .asset(asset)
        .build();
      mocks.memory.searchAccessible.mockResolvedValue([getForMemory(memory)]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
      mocks.user.getMetadata.mockResolvedValue([
        { key: UserMetadataKey.Preferences, value: { memories: { types: { season_recap: false } } } },
      ]);

      await expect(sut.search(factory.auth({ user: { id: userId } }), {})).resolves.toEqual([]);
    });

    it('should hide a memory whose type an admin disabled globally', async () => {
      const userId = newUuid();
      const asset = AssetFactory.create();
      const memory = MemoryFactory.from({
        ownerId: userId,
        type: MemoryType.Rule,
        data: { ruleId: 'recent_trip', dedupeKey: 'k', title: 'Trip' } satisfies RuleMemoryData,
      })
        .asset(asset)
        .build();
      mocks.memory.searchAccessible.mockResolvedValue([getForMemory(memory)]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
      mocks.systemMetadata.get.mockResolvedValue({ memories: { types: { recent_trip: false } } });

      await expect(sut.search(factory.auth({ user: { id: userId } }), {})).resolves.toEqual([]);
    });

    it('should keep a saved memory even when its type is disabled', async () => {
      const userId = newUuid();
      const asset = AssetFactory.create();
      const memory = MemoryFactory.from({
        ownerId: userId,
        type: MemoryType.Rule,
        isSaved: true,
        data: { ruleId: 'season_recap', dedupeKey: 'k', title: 'Summer' } satisfies RuleMemoryData,
      })
        .asset(asset)
        .build();
      mocks.memory.searchAccessible.mockResolvedValue([getForMemory(memory)]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
      mocks.user.getMetadata.mockResolvedValue([
        { key: UserMetadataKey.Preferences, value: { memories: { types: { season_recap: false } } } },
      ]);

      await expect(sut.search(factory.auth({ user: { id: userId } }), {})).resolves.toEqual([
        expect.objectContaining({ id: memory.id }),
      ]);
    });

    it('should keep a memory with an unknown rule id', async () => {
      const userId = newUuid();
      const asset = AssetFactory.create();
      const memory = MemoryFactory.from({
        ownerId: userId,
        type: MemoryType.Rule,
        data: { ruleId: 'foreign_rule', dedupeKey: 'k', title: 'Foreign' } satisfies RuleMemoryData,
      })
        .asset(asset)
        .build();
      mocks.memory.searchAccessible.mockResolvedValue([getForMemory(memory)]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
      mocks.user.getMetadata.mockResolvedValue([
        { key: UserMetadataKey.Preferences, value: { memories: { types: { foreign_rule: false } } } },
      ]);

      await expect(sut.search(factory.auth({ user: { id: userId } }), {})).resolves.toEqual([
        expect.objectContaining({ id: memory.id }),
      ]);
    });
  });

  describe('statistics', () => {
    it('should return memory statistics', async () => {
      const auth = factory.auth();
      const dto = { type: MemoryType.OnThisDay };
      const stats = { total: 5 };
      mocks.memory.statisticsAccessible.mockResolvedValue(stats as any);

      const result = await sut.statistics(auth, dto);

      expect(result).toEqual(stats);
      expect(mocks.memory.statisticsAccessible).toHaveBeenCalledWith(auth.user.id, dto, [
        MemoryType.OnThisDay,
        MemoryType.Rule,
        MemoryType.Birthday,
      ]);
    });

    it('should count on-this-day and birthday memories for a stock client', async () => {
      const auth = stockAuth(newUuid());
      mocks.memory.statisticsAccessible.mockResolvedValue({ total: 1 });

      await sut.statistics(auth, {});

      expect(mocks.memory.statisticsAccessible).toHaveBeenCalledWith(auth.user.id, {}, [
        MemoryType.OnThisDay,
        MemoryType.Birthday,
      ]);
    });

    it('should not count birthday memories for a Gallery app older than 5.8.0', async () => {
      const auth = legacyAppAuth(newUuid());
      mocks.memory.statisticsAccessible.mockResolvedValue({ total: 1 });

      await sut.statistics(auth, {});

      expect(mocks.memory.statisticsAccessible).toHaveBeenCalledWith(auth.user.id, {}, [
        MemoryType.OnThisDay,
        MemoryType.Rule,
      ]);
    });
  });

  describe('stock clients', () => {
    // In SQL, before the page limit, so a page holds `size` memories the client can decode.
    it('should ask the repository for the upstream memory types only for a stock client', async () => {
      const userId = newUuid();
      mocks.memory.searchAccessible.mockResolvedValue([]);

      await sut.search(stockAuth(userId), { size: 10, page: 1 });

      expect(mocks.memory.searchAccessible).toHaveBeenCalledWith(
        userId,
        { size: 10, page: 1 },
        nothingHidden,
        [],
        [MemoryType.OnThisDay, MemoryType.Birthday],
      );
    });

    it('should not return a rule memory by id to a stock client', async () => {
      const userId = newUuid();
      const rule = MemoryFactory.create({
        ownerId: userId,
        type: MemoryType.Rule,
        data: { ruleId: 'season_recap', dedupeKey: 'k', title: 'Summer' } satisfies RuleMemoryData,
      });
      mocks.memory.get.mockResolvedValue(getForMemory(rule));
      mocks.access.memory.checkAlbumAccess.mockResolvedValue(new Set([rule.id]));

      await expect(sut.get(stockAuth(userId), rule.id)).rejects.toBeInstanceOf(BadRequestException);
      await expect(sut.get(factory.auth({ user: { id: userId } }), rule.id)).resolves.toMatchObject({ id: rule.id });
    });
    // OD-3: upstream lists birthday memories to every client; only a Gallery app older than 5.8.0 cannot decode one.
    // The types are filtered in SQL, before the page limit (MemoryRepository.searchAccessible).
    it('should list a birthday memory to stock clients and current Gallery clients, not to an older Gallery app', async () => {
      const userId = newUuid();
      mocks.memory.searchAccessible.mockResolvedValue([]);
      const types = async (auth: ReturnType<typeof factory.auth>) => {
        mocks.memory.searchAccessible.mockClear();
        await sut.search(auth, {});
        return mocks.memory.searchAccessible.mock.calls[0][4];
      };

      await expect(types(stockAuth(userId))).resolves.toEqual([MemoryType.OnThisDay, MemoryType.Birthday]);
      await expect(types(factory.auth({ user: { id: userId } }))).resolves.toEqual([
        MemoryType.OnThisDay,
        MemoryType.Rule,
        MemoryType.Birthday,
      ]);
      await expect(types(legacyAppAuth(userId))).resolves.toEqual([MemoryType.OnThisDay, MemoryType.Rule]);
    });

    it('should return a birthday memory by id to a stock client', async () => {
      const userId = newUuid();
      const birthday = MemoryFactory.create({
        ownerId: userId,
        type: MemoryType.Birthday,
        data: { personId: newUuid(), personName: 'Alice', year: 1990 },
      });
      mocks.memory.get.mockResolvedValue(getForMemory(birthday));
      mocks.access.memory.checkAlbumAccess.mockResolvedValue(new Set([birthday.id]));

      await expect(sut.get(stockAuth(userId), birthday.id)).resolves.toMatchObject({ id: birthday.id });
    });
  });

  describe('get', () => {
    it('should throw an error when no access', async () => {
      await expect(sut.get(factory.auth(), 'not-found')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should throw an error when the memory is not found', async () => {
      const [memoryId] = newUuids();

      mocks.access.memory.checkAlbumAccess.mockResolvedValue(new Set([memoryId]));
      mocks.memory.get.mockResolvedValue(void 0);

      await expect(sut.get(factory.auth(), memoryId)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should get a memory by id', async () => {
      const userId = newUuid();
      const memory = MemoryFactory.create({ ownerId: userId });

      mocks.memory.get.mockResolvedValue(getForMemory(memory));
      mocks.access.memory.checkAlbumAccess.mockResolvedValue(new Set([memory.id]));

      await expect(sut.get(factory.auth({ user: { id: userId } }), memory.id)).resolves.toMatchObject({
        id: memory.id,
      });

      // #1041: the viewer id, their hidden scope (§6.2) and the visible spaces carrying §3's rescue arm.
      expect(sut.resolveViewerScope).toHaveBeenCalledWith(
        expect.objectContaining({ user: expect.objectContaining({ id: userId }) }),
        'memories',
      );
      expect(mocks.memory.get).toHaveBeenCalledWith(memory.id, userId, nothingHidden, []);
      expect(mocks.access.memory.checkAlbumAccess).toHaveBeenCalledWith(userId, new Set([memory.id]));
    });

    // Gallery fork (owner, 2026-12-28, album memories C): a memory is READ by its album's members — the
    // `ownerId` column is only the album's first owner at generation, never an access grant.
    it('should not grant read access through memory.ownerId', async () => {
      const userId = newUuid();
      const memory = MemoryFactory.create({ ownerId: userId });

      mocks.memory.get.mockResolvedValue(getForMemory(memory));
      mocks.access.memory.checkAlbumAccess.mockResolvedValue(new Set());

      await expect(sut.get(factory.auth({ user: { id: userId } }), memory.id)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(mocks.access.memory.checkOwnerAccess).not.toHaveBeenCalled();
    });
  });

  // Gallery fork (owner, 2026-12-28, album memories C, decision 2): memories are read-only — the server
  // refuses every mutation with 403 `Memory is read-only`, for everyone, whatever the caller's role.
  describe('read-only mutations', () => {
    const auth = factory.auth();
    const memoryId = newUuid();

    it('should refuse create', async () => {
      const call = sut.create(auth, {
        type: MemoryType.OnThisDay,
        data: { year: 2024 } as OnThisDayData,
        memoryAt: new Date(),
      });

      await expect(call).rejects.toBeInstanceOf(ForbiddenException);
      await expect(call).rejects.toThrow('Memory is read-only');
      expect(mocks.memory.create).not.toHaveBeenCalled();
    });

    it('should refuse update (saved / seen / date)', async () => {
      for (const dto of [{ isSaved: true }, { seenAt: new Date() }, { memoryAt: new Date() }]) {
        const call = sut.update(auth, memoryId, dto);
        await expect(call).rejects.toBeInstanceOf(ForbiddenException);
        await expect(call).rejects.toThrow('Memory is read-only');
      }
      expect(mocks.memory.update).not.toHaveBeenCalled();
    });

    it('should refuse delete', async () => {
      const call = sut.remove(auth, memoryId);

      await expect(call).rejects.toBeInstanceOf(ForbiddenException);
      await expect(call).rejects.toThrow('Memory is read-only');
      expect(mocks.memory.delete).not.toHaveBeenCalled();
    });

    it('should refuse adding assets', async () => {
      const call = sut.addAssets(auth, memoryId, { ids: [newUuid()] });

      await expect(call).rejects.toBeInstanceOf(ForbiddenException);
      await expect(call).rejects.toThrow('Memory is read-only');
      expect(mocks.memory.addAssetIds).not.toHaveBeenCalled();
    });

    it('should refuse removing assets', async () => {
      const call = sut.removeAssets(auth, memoryId, { ids: [newUuid()] });

      await expect(call).rejects.toBeInstanceOf(ForbiddenException);
      await expect(call).rejects.toThrow('Memory is read-only');
      expect(mocks.memory.removeAssetIds).not.toHaveBeenCalled();
    });
  });
});
