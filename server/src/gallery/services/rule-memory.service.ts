import { Injectable } from '@nestjs/common';
import { DateTime } from 'luxon';
import { OnJob } from 'src/decorators.js';
import type { SystemConfig } from 'src/dtos/config.dto.js';
import { DatabaseLock, JobName, MemoryType, QueueName, SystemMetadataKey } from 'src/enum.js';
import type { MemoryRule, MemoryRuleCandidate } from 'src/gallery/services/memory-rules/memory-rule.interface.js';
import {
  getAdminAvailableMemoryTypeKeys,
  getMemoryTypeFloor,
  getMemoryTypeKeyForMemory,
  getMemoryTypeMetadata,
  isMemoryTypeVisible,
} from 'src/gallery/services/memory-rules/memory-type.metadata.js';
import { createMemoryRules } from 'src/gallery/services/memory-rules/memory-type.registry.js';
import { planReservation, type ReservableMemory } from 'src/gallery/services/memory-rules/reservation.util.js';
import { MemoryThemeSearchAdapter } from 'src/gallery/services/memory-rules/theme-search.adapter.js';
import type { ThemeSearchPort } from 'src/gallery/services/memory-rules/theme-search.port.js';
import { BaseService } from 'src/services/base.service.js';
import type { MemoriesState, RuleMemoryData } from 'src/types.js';

/** Upstream's on-this-day look-ahead (`DAYS` in memory.service.ts); the nightly reconcile covers the same window. */
const DAYS = 3;

/**
Cap on rule memories *visible* on a given day, so a multi-day recap holds its slot for its
whole window. Sized from the worst-case overlap of the current rules: the calendar-fixed
windows only ever overlap two deep (e.g. a month/season recap over `person_throwback` 13–19),
plus `recent_trip` and `trip_anniversary`, which can start on any day — four lingering cards.
The remaining two slots keep the date-anchored 1-day rules from ever being crowded out.
*/
export const RULE_DAILY_LIMIT = 6;

/**
Claim-order bands. Offsets are far larger than any real rule score (all are well under 1,000),
so type always outranks score: an `on_this_day` can never overtake a rule memory,
and no rule memory can overtake an unmanaged one. See spec §6.3.
*/
const RANK_UNMANAGED = 2_000_000;
const RANK_RULE = 1_000_000;
const RANK_ON_THIS_DAY = 0;

interface MemoryOverlapRow {
  id: string;
  type: string;
  data: unknown;
  isSaved: boolean;
  showAt: Date | null;
  hideAt: Date | null;
  assets: { id: string }[];
}

const isVisibleOn = (row: Pick<MemoryOverlapRow, 'showAt' | 'hideAt'>, target: DateTime): boolean => {
  const start = target.startOf('day').toJSDate();
  const end = target.endOf('day').toJSDate();
  return (row.showAt === null || row.showAt <= end) && (row.hideAt === null || row.hideAt >= start);
};

/**
The rule-memory engine. MemoryGenerate queues this job once upstream's on-this-day pass is done, so a rule memory
can still supersede that day's on-this-day card and the overlap reconcile sees both.
*/
@Injectable()
export class RuleMemoryService extends BaseService {
  @OnJob({ name: JobName.MemoryRuleGenerate, queue: QueueName.BackgroundTask })
  async onRuleMemoriesCreate() {
    // Gallery fork (owner, 2026-12-28, album memories B2): rule memories are generated PER ALBUM, the same
    // shape as the on-this-day pass — a memory's visibility is album membership
    // (album-memories-plan-2026-12-26). Only the ADMIN toggle gates generation (and picks the enabled rule
    // kinds); a user's own rule-type toggles are visibility filters on the read path (`MemoryService.search`).
    const config = await this.getConfig({ withCache: false });
    const availableTypes = getAdminAvailableMemoryTypeKeys(config.memories);
    const enabledRuleKeys = [...availableTypes].filter((key) => getMemoryTypeMetadata(key)?.kind === 'rule');
    const targets = await this.albumRepository.getMemoryGenerationTargets();

    await this.databaseRepository.withLock(DatabaseLock.MemoryCreation, async () => {
      const state = (await this.systemMetadataRepository.get(SystemMetadataKey.MemoriesState)) ?? {};
      const nextState = { ...state };
      const today = DateTime.utc().startOf('day');
      const lastRuleDate = nextState.lastRuleDate
        ? DateTime.fromISO(nextState.lastRuleDate).startOf('day')
        : today.minus({ days: 1 });

      for (let target = lastRuleDate.plus({ days: 1 }); target <= today; target = target.plus({ days: 1 })) {
        this.logger.log(`Creating rule memories for ${target.toISO()}`);
        try {
          await Promise.all(
            targets.map(({ albumId, ownerId }) => this.createRuleMemories(albumId, ownerId, target, enabledRuleKeys)),
          );
          nextState.lastRuleDate = target.toISO()!;
          await this.systemMetadataRepository.set(SystemMetadataKey.MemoriesState, {
            ...nextState,
          });
        } catch (error) {
          this.logger.error(`Failed to create rule memories for ${target.toISO()}: ${error}`);
        }
      }

      // `today` is already declared above for the rule loop — reuse it rather than introducing a
      // second name for the same value. Wrapped in try/catch to fail soft, matching every other
      // phase in this method: a lookup error here must not block the nightly reconcile pass below.
      try {
        await this.backfillMemoryOverlap(
          targets.map(({ albumId }) => albumId),
          today,
          nextState,
          availableTypes,
        );
      } catch (error) {
        this.logger.error(`Failed to backfill memory overlap: ${error}`);
      }

      const reconcileTo = today.plus({ days: DAYS });
      for (const { albumId } of targets) {
        try {
          await this.reconcileMemoryOverlap(albumId, today, reconcileTo, availableTypes);
        } catch (error) {
          this.logger.error(`Failed to reconcile memory overlap for ${albumId}: ${error}`);
        }
      }
    });
  }

  /**
  A memory may be stripped or deleted only when it is unambiguously one this job generated.
  `MemoryType` has just two values and `POST /memories` accepts both, so a hand-made memory is
  indistinguishable by type alone — hence the `showAt`/`hideAt` and registry checks. Anything
  else still claims its assets (otherwise the duplicate survives) but is never modified.
  See spec §6.2.1.
  */
  private toReservable(row: MemoryOverlapRow, stripped: Map<string, Set<string>>): ReservableMemory {
    const key = getMemoryTypeKeyForMemory(row.type as MemoryType, row.data);
    const isKnownType = key !== undefined && getMemoryTypeMetadata(key) !== undefined;
    const managed = !row.isSaved && row.showAt !== null && row.hideAt !== null && isKnownType;

    const alreadyStripped = stripped.get(row.id);
    const assetIds = row.assets.map(({ id }) => id).filter((id) => !alreadyStripped?.has(id));

    // `data` is untyped JSON from storage — a corrupt/foreign row's `score` need not be a number.
    // Without the `Number.isFinite` guard a non-numeric value yields NaN, which poisons `priority`
    // and makes the comparator degrade silently (NaN comparisons are always false).
    const rawScore = (row.data as RuleMemoryData | null | undefined)?.score;
    const score = typeof rawScore === 'number' && Number.isFinite(rawScore) ? rawScore : 0;

    return {
      id: row.id,
      assetIds,
      managed,
      floor: getMemoryTypeFloor(key),
      priority: managed ? (row.type === MemoryType.Rule ? RANK_RULE + score : RANK_ON_THIS_DAY) : RANK_UNMANAGED,
    };
  }

  /**
  Reconcile overlap across history, once. The nightly window only reaches `today + DAYS`, but
  the memories index lists a year of history, so without this the duplicates already on screen
  would survive until retention expired them. Days outer / albums inner (Gallery fork, 2026-12-28:
  albums, not users), so one cursor makes it resumable — the same shape as `lastOnThisDayDate`.
  */
  private async backfillMemoryOverlap(
    albumIds: string[],
    today: DateTime,
    state: MemoriesState,
    availableTypes: Set<string>,
  ) {
    if (
      state.overlapBackfilledAt &&
      DateTime.fromISO(state.overlapBackfilledAt, { zone: 'utc' }).startOf('day') >= today
    ) {
      return;
    }

    const oldest = await this.memoryRuleAssetRepository.getOldestMemoryDate();
    if (!oldest) {
      state.overlapBackfilledAt = today.toISO()!;
      await this.systemMetadataRepository.set(SystemMetadataKey.MemoriesState, { ...state });
      return;
    }

    // `{ zone: 'utc' }` is load-bearing: without it fromISO builds a LOCAL DateTime, and
    // startOf('day') then lands on a different instant than the UTC `today` it is compared to.
    // Tests would pass in UTC CI and fail on a machine west of Greenwich.
    const start = state.overlapBackfilledAt
      ? DateTime.fromISO(state.overlapBackfilledAt, { zone: 'utc' }).startOf('day').plus({ days: 1 })
      : DateTime.fromJSDate(oldest, { zone: 'utc' }).startOf('day');

    for (let target = start; target <= today; target = target.plus({ days: 1 })) {
      for (const albumId of albumIds) {
        try {
          await this.reconcileMemoryOverlap(albumId, target, target, availableTypes);
        } catch (error) {
          this.logger.error(`Failed to backfill memory overlap for ${albumId} on ${target.toISO()}: ${error}`);
        }
      }

      state.overlapBackfilledAt = target.toISO()!;
      await this.systemMetadataRepository.set(SystemMetadataKey.MemoriesState, { ...state });
    }
  }

  /**
  Make every day in `[from, to]` non-overlapping for one album: no photo appears in two of that
  day's memories, and a generated memory left under its floor is deleted. Resolving per day is
  what keeps it exact — two memories whose windows never overlap are never forced apart.
  */
  private async reconcileMemoryOverlap(albumId: string, from: DateTime, to: DateTime, availableTypes: Set<string>) {
    const allRows = (await this.memoryRuleAssetRepository.getForOverlapReconcile(albumId, {
      from: from.startOf('day').toJSDate(),
      to: to.endOf('day').toJSDate(),
    })) as MemoryOverlapRow[];

    // A memory whose type is currently invisible (admin-disabled) must be dropped from consideration
    // entirely — it can neither claim assets nor be stripped or deleted itself. `search` hides these
    // rows but nothing deletes them, so without this filter an invisible memory still ranks and
    // claims, and can end up deleting a *visible* lower-ranked card that lost its assets to something
    // nobody can even see. See spec F1. Reuses `isMemoryTypeVisible` (used by `search`) rather than a
    // second copy that can drift.
    //
    // Gallery fork (owner, 2026-12-28, album memories B2): an album memory is generated and reconciled
    // for every member at once, so there is no single user's preference to consult — the user-type map
    // is empty and only the admin toggle can make a type invisible here. Per-user toggles still hide
    // types on the read path (`MemoryService.search`).
    const rows = allRows.filter((row) =>
      isMemoryTypeVisible({ type: row.type as MemoryType, data: row.data, isSaved: row.isSaved }, availableTypes, {}),
    );

    if (rows.length === 0) {
      return;
    }

    const stripped = new Map<string, Set<string>>();
    const removed = new Set<string>();

    for (let target = from.startOf('day'); target <= to.startOf('day'); target = target.plus({ days: 1 })) {
      const visible = rows.filter((row) => !removed.has(row.id) && isVisibleOn(row, target));
      if (visible.length === 0) {
        continue;
      }

      const plan = planReservation(visible.map((row) => this.toReservable(row, stripped)));

      for (const { memoryId, assetIds } of plan.strip) {
        const set = stripped.get(memoryId) ?? new Set<string>();
        for (const assetId of assetIds) {
          set.add(assetId);
        }
        stripped.set(memoryId, set);
      }

      for (const id of plan.remove) {
        removed.add(id);
      }
    }

    for (const id of removed) {
      stripped.delete(id);
      await this.memoryRepository.delete(id);
    }

    for (const [memoryId, assetIds] of stripped) {
      await this.memoryRepository.removeAssetIds(memoryId, [...assetIds]);
    }
  }

  private themeSearchPort?: ThemeSearchPort;

  /** Overridable seam: the medium test subclasses RuleMemoryService to inject a stub. */
  protected createThemeSearchPort(): ThemeSearchPort {
    return new MemoryThemeSearchAdapter(
      this.machineLearningRepository,
      this.searchRepository,
      () => this.getConfig({ withCache: true }),
      this.logger,
    );
  }

  /**
  Memoized per-service-instance: the adapter holds the embedding cache, so a theme is encoded
  once per process rather than once per user per night.
  */
  private getThemeSearchPort(): ThemeSearchPort {
    this.themeSearchPort ??= this.createThemeSearchPort();
    return this.themeSearchPort;
  }

  private getMemoryRules(enabledKeys: Iterable<string>, memories: SystemConfig['memories']): MemoryRule[] {
    return createMemoryRules(enabledKeys, {
      galleryPersonRepository: this.galleryPersonRepository,
      memoryRuleAssetRepository: this.memoryRuleAssetRepository,
      themeSearchPort: this.getThemeSearchPort(),
      memories,
    });
  }

  private async createRuleMemories(
    albumId: string,
    ownerId: string,
    target: DateTime,
    enabledRuleKeys: Iterable<string>,
  ) {
    // Gallery fork (owner, 2026-12-28, album memories B2): the daily cap is per ALBUM (`countRuleMemories`
    // replaces the owner-scoped `MemoryRepository.search`), and the memory row carries `albumId` plus the
    // album's first owner.
    const existingRuleMemories = await this.memoryRuleAssetRepository.countRuleMemories(albumId, target.toJSDate());
    const remainingSlots = Math.max(0, RULE_DAILY_LIMIT - existingRuleMemories);

    if (remainingSlots === 0) {
      return;
    }

    const startOfDay = target.startOf('day');
    const showAt = startOfDay.toJSDate();
    const seenDedupeKeys = new Set<string>();
    // A multi-day (recap) rule may occupy at most one slot per trigger day. Without this, a
    // single recap type that qualifies for several past years could take BOTH daily slots and
    // hold them for its whole 7–10-day window, monthly starving the 1-day rules. 1-day rules
    // are unaffected and may still fill every remaining slot on their own day.
    const insertedMultiDayRuleIds = new Set<string>();
    const evaluatedCandidates = await this.evaluateRuleCandidates(albumId, ownerId, target, enabledRuleKeys);
    const candidates = evaluatedCandidates.toSorted((left, right) => right.score - left.score);
    let inserted = 0;

    for (const candidate of candidates) {
      if (inserted >= remainingSlots) {
        break;
      }

      if (seenDedupeKeys.has(candidate.dedupeKey)) {
        continue;
      }

      seenDedupeKeys.add(candidate.dedupeKey);

      const isMultiDay = (candidate.visibleForDays ?? 1) > 1;
      if (isMultiDay && insertedMultiDayRuleIds.has(candidate.ruleId)) {
        continue;
      }

      if (await this.memoryRuleAssetRepository.hasRuleMemory(albumId, candidate.ruleId, candidate.dedupeKey)) {
        continue;
      }

      const hideAt = startOfDay
        .plus({ days: Math.max(1, candidate.visibleForDays ?? 1) - 1 })
        .endOf('day')
        .toJSDate();

      await this.memoryRepository.create(
        {
          albumId,
          ownerId,
          type: MemoryType.Rule,
          data: {
            ruleId: candidate.ruleId,
            dedupeKey: candidate.dedupeKey,
            title: candidate.title,
            subtitle: candidate.subtitle,
            score: candidate.score,
            context: candidate.context,
          },
          memoryAt: candidate.memoryAt.toJSDate(),
          showAt,
          hideAt,
        },
        new Set(candidate.assetIds),
      );
      // A card that stands in for the day's plain "N years ago" memory replaces it rather than
      // sitting beside it — the two hold substantially the same photos. Safe to run after the
      // insert: the on-this-day loop writes up to DAYS ahead and runs first inside this lock,
      // so that memory already exists, and its cursor only ever moves forward, so it is never
      // recreated afterwards. (Resetting MemoriesState can bring the pair back for a few days;
      // retention clears it.)
      for (const year of candidate.supersedesOnThisDayYears ?? []) {
        await this.memoryRuleAssetRepository.deleteOnThisDay({ albumId, year, showAt });
      }
      if (isMultiDay) {
        insertedMultiDayRuleIds.add(candidate.ruleId);
      }
      inserted++;
    }
  }

  private async evaluateRuleCandidates(
    albumId: string,
    ownerId: string,
    target: DateTime,
    enabledRuleKeys: Iterable<string>,
  ): Promise<MemoryRuleCandidate[]> {
    const candidates: MemoryRuleCandidate[] = [];
    const { memories } = await this.getConfig({ withCache: true });

    for (const rule of this.getMemoryRules(enabledRuleKeys, memories)) {
      try {
        candidates.push(...(await rule.evaluate({ albumId, ownerId, target })));
      } catch (error) {
        this.logger.error(
          `Failed to evaluate memory rule ${rule.id} for album ${albumId} on ${target.toISO()}: ${error}`,
        );
      }
    }

    return candidates;
  }
}
