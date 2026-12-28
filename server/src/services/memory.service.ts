import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { DateTime } from 'luxon';
import { Memory } from 'src/database.js';
import { OnJob } from 'src/decorators.js';
import { BulkIdResponseDto, BulkIdsDto } from 'src/dtos/asset-ids.response.dto.js';
import { AuthDto } from 'src/dtos/auth.dto.js';
import {
  MemoryCreateDto,
  MemoryResponseDto,
  MemorySearchDto,
  MemoryUpdateDto,
  mapMemory,
} from 'src/dtos/memory.dto.js';
import { DatabaseLock, JobName, MemoryType, Permission, QueueName, SystemMetadataKey } from 'src/enum.js';
import {
  getAdminAvailableMemoryTypeKeys,
  isMemoryTypeVisible,
} from 'src/gallery/services/memory-rules/memory-type.metadata.js';
import { GallerySyncStreams } from 'src/gallery/utils/gallery-sync.streams.js';
import { BaseService } from 'src/services/base.service.js';
import { findOrFail } from 'src/utils/misc.js';
import { getPreferences } from 'src/utils/preferences.js';

const DAYS = 3;

/**
Gallery fork (owner, 2026-12-28, album memories C, decision 2): memories are generated per album and are
READ-ONLY. The server refuses every mutation — create, edit, seen/saved, delete, asset add/remove — with this
message; hiding the buttons on the web (Stage D) is not the enforcement.
*/
const MEMORY_READ_ONLY = 'Memory is read-only';

@Injectable()
export class MemoryService extends BaseService {
  @OnJob({ name: JobName.MemoryGenerate, queue: QueueName.BackgroundTask })
  async onMemoriesCreate() {
    // Gallery fork (owner, 2026-12-26, album memories A2): on-this-day is generated per ALBUM, not per user —
    // a memory's visibility is album membership, so the pass loops the live albums that hold at least one
    // `album_asset` row and stamps each memory with the album + its first owner. Only the admin toggle gates
    // generation: a user's own memory-type toggles are visibility filters on the read path
    // (album-memories-plan-2026-12-26, decisions 1 and 5 — upstream's birthday generator is dropped here).
    const config = await this.getConfig({ withCache: false });
    const targets = getAdminAvailableMemoryTypeKeys(config.memories).has('on_this_day')
      ? await this.albumRepository.getMemoryGenerationTargets()
      : [];

    await this.databaseRepository.withLock(DatabaseLock.MemoryCreation, async () => {
      const state = await this.systemMetadataRepository.get(SystemMetadataKey.MemoriesState);
      const start = DateTime.utc().startOf('day').minus({ days: DAYS });
      const lastOnThisDayDate = state?.lastOnThisDayDate ? DateTime.fromISO(state.lastOnThisDayDate) : start;

      // generate a memory +/- X days from today
      for (let i = 0; i <= DAYS * 2; i++) {
        const target = start.plus({ days: i });
        if (lastOnThisDayDate >= target) {
          continue;
        }

        this.logger.log(`Creating memories for ${target.toISO()}`);
        try {
          await Promise.all(
            targets.map(({ albumId, ownerId }) => this.createOnThisDayMemories(albumId, ownerId, target)),
          );
        } catch (error) {
          this.logger.error(`Failed to create memories for ${target.toISO()}: ${error}`);
        }
        // update system metadata even when there is an error to minimize the chance of duplicates
        await this.systemMetadataRepository.set(SystemMetadataKey.MemoriesState, {
          ...state,
          lastOnThisDayDate: target.toISO(),
        });
      }
    });

    await this.jobRepository.queue({ name: JobName.MemoryRuleGenerate });
  }

  private async createOnThisDayMemories(albumId: string, ownerId: string, target: DateTime) {
    const showAt = target.startOf('day').toISO();
    const hideAt = target.endOf('day').toISO();
    const memories = await this.assetRepository.getByDayOfYearForAlbum(albumId, target);
    await Promise.all(
      memories.map(({ year, assets }) =>
        this.memoryRepository.create(
          {
            albumId,
            ownerId,
            type: MemoryType.OnThisDay,
            data: { year },
            memoryAt: target.set({ year }).toISO()!,
            showAt,
            hideAt,
          },
          new Set(assets.map(({ id }) => id)),
        ),
      ),
    );
  }

  @OnJob({ name: JobName.MemoryCleanup, queue: QueueName.BackgroundTask })
  async onMemoriesCleanup() {
    const config = await this.getConfig({ withCache: false });
    await this.memoryRepository.cleanup(config.memories.retentionDays);
  }

  async search(auth: AuthDto, dto: MemorySearchDto) {
    const { hiddenScope, visibleSpaceIds } = await this.resolveViewerScope(auth, 'memories');
    // Gallery: a stock or third-party client gets only the memory types it can decode, as on sync.
    const memories = await this.memoryRepository.searchAccessible(
      auth.user.id,
      dto,
      hiddenScope,
      visibleSpaceIds,
      GallerySyncStreams.syncedMemoryTypes(!auth.stockClient, !auth.legacyGalleryApp),
    );
    const assetIds = memories.flatMap((memory) => memory.assets.map((asset) => asset.id));
    const allowedAssetIds = await this.checkAccess({ auth, permission: Permission.AssetView, ids: assetIds });

    const config = await this.getConfig({ withCache: true });
    const availableTypes = getAdminAvailableMemoryTypeKeys(config.memories);
    const userTypes = getPreferences((await this.userRepository.getMetadata(auth.user.id)) ?? []).memories.types;

    return memories
      .filter((memory) => isMemoryTypeVisible(memory, availableTypes, userTypes))
      .map((memory) => ({
        ...memory,
        assets: memory.assets.filter((asset) => allowedAssetIds.has(asset.id)),
      }))
      .filter((memory: Memory) => memory.assets.length > 0)
      .map((memory: Memory) => mapMemory(memory, auth));
  }

  statistics(auth: AuthDto, dto: MemorySearchDto) {
    return this.memoryRepository.statisticsAccessible(
      auth.user.id,
      dto,
      GallerySyncStreams.syncedMemoryTypes(!auth.stockClient, !auth.legacyGalleryApp),
    );
  }

  async get(auth: AuthDto, id: string): Promise<MemoryResponseDto> {
    await this.requireAccess({ auth, permission: Permission.MemoryRead, ids: [id] });
    const memory = await this.findOrFail(auth, id);
    // Gallery: a stock client cannot decode a rule memory. Gallery clients keep reading any type by id.
    if (auth.stockClient && !GallerySyncStreams.syncedMemoryTypes(false, true).includes(memory.type)) {
      throw new BadRequestException('Memory not found');
    }
    return mapMemory(memory, auth);
  }

  create(_auth: AuthDto, _dto: MemoryCreateDto): Promise<MemoryResponseDto> {
    // Read-only (album memories C, decision 2): `POST /memories` is refused for everyone.
    return Promise.reject(new ForbiddenException(MEMORY_READ_ONLY));
  }

  update(_auth: AuthDto, _id: string, _dto: MemoryUpdateDto): Promise<MemoryResponseDto> {
    // Read-only: `PUT`/`PATCH /memories/:id` (saved / seen / date) is refused for everyone.
    return Promise.reject(new ForbiddenException(MEMORY_READ_ONLY));
  }

  remove(_auth: AuthDto, _id: string): Promise<void> {
    // Read-only: `DELETE /memories/:id` is refused for everyone.
    return Promise.reject(new ForbiddenException(MEMORY_READ_ONLY));
  }

  addAssets(_auth: AuthDto, _id: string, _dto: BulkIdsDto): Promise<BulkIdResponseDto[]> {
    // Read-only: `PUT /memories/:id/assets` is refused for everyone.
    return Promise.reject(new ForbiddenException(MEMORY_READ_ONLY));
  }

  removeAssets(_auth: AuthDto, _id: string, _dto: BulkIdsDto): Promise<BulkIdResponseDto[]> {
    // Read-only: `DELETE /memories/:id/assets` is refused for everyone.
    return Promise.reject(new ForbiddenException(MEMORY_READ_ONLY));
  }

  private async findOrFail(auth: AuthDto, id: string) {
    // #1041 §4: leave the memory's assets hidden from a viewer's own timeline immediately, not just
    // after the next generation pass — see the repository doc comment.
    const { hiddenScope, visibleSpaceIds } = await this.resolveViewerScope(auth, 'memories');
    return findOrFail(() => this.memoryRepository.get(id, auth.user.id, hiddenScope, visibleSpaceIds), 'Memory');
  }
}
