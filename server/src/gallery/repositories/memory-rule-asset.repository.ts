import { Injectable } from '@nestjs/common';
import { Kysely, NotNull, sql, type ExpressionBuilder } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { DateTime } from 'luxon';
import { InjectKysely } from 'nestjs-kysely';
import { DummyValue, GenerateSql } from 'src/decorators.js';
import { AssetFileType, AssetType, AssetVisibility, MemoryType } from 'src/enum.js';
import { DB } from 'src/schema/index.js';
import { asUuid } from 'src/utils/database.js';
import { asLocalTime } from 'src/utils/date.js';
import { favoriteExistsFor } from 'src/utils/favorite.js';

export interface MemoryAsset {
  id: string;
  localDateTime: Date;
}

export interface MemoryPersonDayCount {
  personId: string;
  day: Date;
  count: number;
}

export interface MemoryLocationCluster {
  country: string | null;
  city: string | null;
  assetCount: number;
  dayCount: number;
  firstDate: Date;
  lastDate: Date;
}

export interface MemoryPeriodAsset {
  id: string;
  localDateTime: Date;
  year: number;
  country: string | null;
  city: string | null;
  isFavorite: boolean;
  type: AssetType;
  duration: number | null;
}

export interface MemoryPeriodFace {
  assetId: string;
  localDateTime: Date;
  year: number;
  personId: string;
  personName: string;
}

export interface MemoryPeriodOptions {
  /** calendar months (1–12) to include */
  months: number[];
  /** optional day-of-month filter (for on-this-day style rules) */
  day?: number;
  /** when set, only assets of this type are returned */
  type?: AssetType;
  /** exclude assets taken after this instant (defensive guard against future-dated assets) */
  takenBefore: Date;
}

/**
Gallery fork (owner, 2026-12-28, album memories B2): album membership IS a memory rule's asset pool — the
album's own `album_asset` rows, whoever uploaded them. Spaces are not used in this install, so there is no
`album_space_asset` contributed arm. Correlates on the query's outer `asset` row (same predicate as
`AssetRepository.getByDayOfYearForAlbum`).
*/
const inAlbum = (albumId: string) => (eb: ExpressionBuilder<DB, 'asset'>) =>
  eb.exists(
    eb
      .selectFrom('album_asset')
      .select(eb.lit(1).as('exists'))
      .whereRef('album_asset.assetId', '=', 'asset.id')
      .where('album_asset.albumId', '=', asUuid(albumId)),
  );

@Injectable()
export class MemoryRuleAssetRepository {
  constructor(@InjectKysely() private db: Kysely<DB>) {}

  @GenerateSql({ params: [DummyValue.UUID, { takenAfter: DummyValue.DATE, takenBefore: DummyValue.DATE }] })
  getMemoryLocationClusters(
    albumId: string,
    { takenAfter, takenBefore }: { takenAfter: Date; takenBefore: Date },
  ): Promise<MemoryLocationCluster[]> {
    return this.db
      .selectFrom('asset')
      .innerJoin('asset_exif', 'asset_exif.assetId', 'asset.id')
      .select([
        'asset_exif.country as country',
        'asset_exif.city as city',
        sql<number>`count(*)::int`.as('assetCount'),
        sql<number>`count(distinct (asset."localDateTime" at time zone 'UTC')::date)::int`.as('dayCount'),
        sql<Date>`min(asset."localDateTime")`.as('firstDate'),
        sql<Date>`max(asset."localDateTime")`.as('lastDate'),
      ])
      .where(inAlbum(albumId))
      .where('asset.visibility', '=', AssetVisibility.Timeline)
      .where('asset.deletedAt', 'is', null)
      .where('asset.localDateTime', '>=', takenAfter)
      .where('asset.localDateTime', '<=', takenBefore)
      .where('asset_exif.country', 'is not', null)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('asset_file')
            .select('asset_file.assetId')
            .whereRef('asset_file.assetId', '=', 'asset.id')
            .where('asset_file.type', '=', AssetFileType.Preview),
        ),
      )
      .groupBy(['asset_exif.country', 'asset_exif.city'])
      .orderBy('assetCount', 'desc')
      .execute();
  }

  @GenerateSql({
    params: [
      DummyValue.UUID,
      {
        country: DummyValue.STRING,
        city: DummyValue.STRING,
        takenAfter: DummyValue.DATE,
        takenBefore: DummyValue.DATE,
      },
    ],
  })
  getMemoryAssetsForLocation(
    albumId: string,
    {
      country,
      city,
      takenAfter,
      takenBefore,
    }: { country: string; city: string | null; takenAfter: Date; takenBefore: Date },
  ): Promise<MemoryAsset[]> {
    return this.db
      .selectFrom('asset')
      .select(['asset.id', 'asset.localDateTime'])
      .innerJoin('asset_exif', 'asset_exif.assetId', 'asset.id')
      .where(inAlbum(albumId))
      .where('asset.visibility', '=', AssetVisibility.Timeline)
      .where('asset.deletedAt', 'is', null)
      .where('asset.localDateTime', '>=', takenAfter)
      .where('asset.localDateTime', '<=', takenBefore)
      .where('asset_exif.country', '=', country)
      .$if(city !== null, (qb) => qb.where('asset_exif.city', '=', city))
      .$if(city === null, (qb) => qb.where('asset_exif.city', 'is', null))
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('asset_file')
            .select('asset_file.assetId')
            .whereRef('asset_file.assetId', '=', 'asset.id')
            .where('asset_file.type', '=', AssetFileType.Preview),
        ),
      )
      .orderBy('asset.localDateTime', 'asc')
      .execute();
  }

  @GenerateSql({ params: [DummyValue.UUID, DummyValue.UUID, { months: [7], takenBefore: DummyValue.DATE }] })
  getMemoryAssetsForPeriod(
    albumId: string,
    favoriteOwnerId: string,
    { months, day, type, takenBefore }: MemoryPeriodOptions,
  ): Promise<MemoryPeriodAsset[]> {
    // #763: favorites are a per-user overlay row, not a column on the asset. The pool is the album
    // (`album_asset`, below), so there is no single user whose favourites are "the album's": the projection
    // reads the album's FIRST OWNER's overlay row (the user the generated memory is stamped with), and
    // `isFavorite` is only a tiebreak inside the rules (`video_moments` picks favourites first), never a
    // scope. `$narrowType` pins the EXISTS result to `boolean`: Kysely types it `SqlBool`
    // (`boolean | number`), which does not satisfy `MemoryPeriodAsset.isFavorite`, but the pg driver only
    // ever returns a boolean for it.
    return this.db
      .selectFrom('asset')
      .leftJoin('asset_exif', 'asset_exif.assetId', 'asset.id')
      .select([
        'asset.id',
        'asset.localDateTime',
        'asset.type',
        'asset.duration',
        'asset_exif.country as country',
        'asset_exif.city as city',
      ])
      .select((eb) => favoriteExistsFor(eb, favoriteOwnerId).as('isFavorite'))
      .$narrowType<{ isFavorite: boolean }>()
      .select(sql<number>`extract(year from (asset."localDateTime" at time zone 'UTC'))::int`.as('year'))
      .where(inAlbum(albumId))
      .where('asset.visibility', '=', AssetVisibility.Timeline)
      .where('asset.deletedAt', 'is', null)
      .where('asset.localDateTime', '<=', takenBefore)
      .where(sql<number>`extract(month from (asset."localDateTime" at time zone 'UTC'))::int`, 'in', months)
      .$if(day !== undefined, (qb) =>
        qb.where(sql<number>`extract(day from (asset."localDateTime" at time zone 'UTC'))::int`, '=', day!),
      )
      .$if(type !== undefined, (qb) => qb.where('asset.type', '=', type!))
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('asset_file')
            .select('asset_file.assetId')
            .whereRef('asset_file.assetId', '=', 'asset.id')
            .where('asset_file.type', '=', AssetFileType.Preview),
        ),
      )
      .orderBy('asset.localDateTime', 'asc')
      .execute();
  }

  @GenerateSql({ params: [DummyValue.UUID, { months: [6], takenBefore: DummyValue.DATE }] })
  getMemoryFacesForPeriod(
    albumId: string,
    { months, takenBefore }: { months: number[]; takenBefore: Date },
  ): Promise<MemoryPeriodFace[]> {
    return (
      this.db
        .selectFrom('asset')
        .innerJoin('asset_face', 'asset_face.assetId', 'asset.id')
        .innerJoin('person', 'person.personGroupId', 'asset_face.personGroupId')
        .select([
          'asset.id as assetId',
          'asset.localDateTime',
          'person.personGroupId as personId',
          'person.name as personName',
        ])
        .select(sql<number>`extract(year from (asset."localDateTime" at time zone 'UTC'))::int`.as('year'))
        .where(inAlbum(albumId))
        .where('asset.visibility', '=', AssetVisibility.Timeline)
        .where('asset.deletedAt', 'is', null)
        .where('asset.localDateTime', '<=', takenBefore)
        .where(sql<number>`extract(month from (asset."localDateTime" at time zone 'UTC'))::int`, 'in', months)
        .where('asset_face.deletedAt', 'is', null)
        .where('asset_face.isVisible', '=', true)
        // A face person belongs to the asset's uploader (`person` is keyed (ownerId, personGroupId)), so the
        // album pool pairs the person with `asset.ownerId`, not with one fixed owner (B2).
        .whereRef('person.ownerId', '=', 'asset.ownerId')
        .where('person.name', '!=', '')
        .where('person.isHidden', '=', false)
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('asset_file')
              .select('asset_file.assetId')
              .whereRef('asset_file.assetId', '=', 'asset.id')
              .where('asset_file.type', '=', AssetFileType.Preview),
          ),
        )
        .orderBy('asset.localDateTime', 'asc')
        .execute()
    );
  }

  /**
  One row per (person, calendar day) among `personIds`, with the distinct asset count that day.
  Predicates mirror `getMemoryFacesForPeriod` — Timeline visibility, not deleted, previewable —
  so a person's density is never skewed by archived or preview-less assets.
  */
  @GenerateSql({ params: [DummyValue.UUID, [DummyValue.UUID], { takenBefore: DummyValue.DATE }] })
  getMemoryPersonDailyCounts(
    albumId: string,
    personIds: string[],
    { takenBefore }: { takenBefore: Date },
  ): Promise<MemoryPersonDayCount[]> {
    return this.db
      .selectFrom('asset')
      .innerJoin('asset_face', 'asset_face.assetId', 'asset.id')
      .select('asset_face.personGroupId as personId')
      .select(sql<Date>`date_trunc('day', asset."localDateTime" at time zone 'UTC')`.as('day'))
      .select((eb) =>
        eb.fn
          .count(eb.fn('distinct', ['asset.id']))
          .$castTo<number>()
          .as('count'),
      )
      .$narrowType<{ personId: NotNull }>()
      .where(inAlbum(albumId))
      .where('asset.visibility', '=', AssetVisibility.Timeline)
      .where('asset.deletedAt', 'is', null)
      .where('asset.localDateTime', '<=', takenBefore)
      .where('asset_face.personGroupId', 'in', personIds)
      .where('asset_face.deletedAt', 'is', null)
      .where('asset_face.isVisible', '=', true)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('asset_file')
            .select('asset_file.assetId')
            .whereRef('asset_file.assetId', '=', 'asset.id')
            .where('asset_file.type', '=', AssetFileType.Preview),
        ),
      )
      .groupBy(['asset_face.personGroupId', 'day'])
      .orderBy('asset_face.personGroupId')
      .orderBy('day', 'asc')
      .execute();
  }

  /**
  Assets of one person inside an inclusive `[from, to]` day window (`to` is a calendar day, so
  the upper bound is exclusive of the following day). Bounded by a ≤14-day window — no `LIMIT`.
  Do not add an `ORDER BY asset.id … LIMIT n` — that returns the n lowest UUIDs, an arbitrary
  sample, not the most recent assets.
  */
  @GenerateSql({ params: [DummyValue.UUID, DummyValue.UUID, { from: DummyValue.DATE, to: DummyValue.DATE }] })
  getMemoryAssetsForPersonWindow(
    albumId: string,
    personId: string,
    { from, to }: { from: Date; to: Date },
  ): Promise<MemoryAsset[]> {
    // `to` is the chapter's last day at UTC midnight, so the upper bound must be exclusive of the
    // following day — otherwise assets later on the final day (after `to`'s midnight) are dropped.
    const toExclusive = new Date(to.getTime() + 24 * 60 * 60 * 1000);

    return this.db
      .selectFrom('asset')
      .select(['asset.id', 'asset.localDateTime'])
      .innerJoin('asset_face', 'asset_face.assetId', 'asset.id')
      .where(inAlbum(albumId))
      .where('asset_face.personGroupId', '=', personId)
      .where('asset_face.deletedAt', 'is', null)
      .where('asset_face.isVisible', '=', true)
      .where('asset.visibility', '=', AssetVisibility.Timeline)
      .where('asset.deletedAt', 'is', null)
      .where('asset.localDateTime', '>=', from)
      .where('asset.localDateTime', '<', toExclusive)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('asset_file')
            .select('asset_file.assetId')
            .whereRef('asset_file.assetId', '=', 'asset.id')
            .where('asset_file.type', '=', AssetFileType.Preview),
        ),
      )
      .distinctOn(['asset.id'])
      .orderBy('asset.id')
      .orderBy('asset.localDateTime', 'asc')
      .execute();
  }

  /**
  Memories of one ALBUM whose visible window overlaps `window`, with the asset ids they
  actually render (Gallery fork, 2026-12-28: keyed on `memory.albumId`, not `memory.ownerId` — a memory
  belongs to its album). The asset filters MUST stay identical to `MemoryRepository.search` — floors are
  measured over what the card shows, and an asset carrying a hidden person's face is not shown.
  */
  @GenerateSql({ params: [DummyValue.UUID, { from: DummyValue.DATE, to: DummyValue.DATE }] })
  getForOverlapReconcile(albumId: string, window: { from: Date; to: Date }) {
    return this.db
      .selectFrom('memory')
      .select(['memory.id', 'memory.type', 'memory.data', 'memory.isSaved', 'memory.showAt', 'memory.hideAt'])
      .select((eb) =>
        jsonArrayFrom(
          eb
            .selectFrom('asset')
            .select(['asset.id'])
            .innerJoin('memory_asset', 'asset.id', 'memory_asset.assetId')
            .whereRef('memory_asset.memoriesId', '=', 'memory.id')
            .where('asset.visibility', '=', sql.lit(AssetVisibility.Timeline))
            .where('asset.deletedAt', 'is', null)
            .where((eb) =>
              eb.not(
                eb.exists(
                  eb
                    .selectFrom('asset_face')
                    .innerJoin('person', (join) =>
                      join
                        .onRef('person.personGroupId', '=', 'asset_face.personGroupId')
                        .onRef('person.ownerId', '=', 'asset.ownerId'),
                    )
                    .select((eb) => eb.val(1).as('one'))
                    .whereRef('asset_face.assetId', '=', 'asset.id')
                    .where('person.isHidden', '=', true),
                ),
              ),
            )
            .orderBy('asset.localDateTime', 'asc'),
        ).as('assets'),
      )
      .where('memory.albumId', '=', albumId)
      .where('memory.deletedAt', 'is', null)
      .where((eb) => eb.or([eb('memory.showAt', 'is', null), eb('memory.showAt', '<=', window.to)]))
      .where((eb) => eb.or([eb('memory.hideAt', 'is', null), eb('memory.hideAt', '>=', window.from)]))
      .orderBy('memory.id')
      .execute();
  }

  /**
  Earliest day any memory becomes visible, across all owners — the start of the one-off
  overlap backfill. `coalesce` mirrors `MemoryRepository.cleanup`, so a memory with no `showAt` still counts.
  */
  @GenerateSql()
  async getOldestMemoryDate(): Promise<Date | null> {
    const row = await this.db
      .selectFrom('memory')
      .select(sql<Date | null>`min(coalesce("showAt", "createdAt"))`.as('oldest'))
      .where('deletedAt', 'is', null)
      .executeTakeFirst();

    return row?.oldest ?? null;
  }

  /**
  Remove the plain `on_this_day` memory a rule memory has just superseded. Scoped to one
  album (Gallery fork, 2026-12-28: `memory.albumId`, not `memory.ownerId`), one trigger day and one year,
  and never touches a saved memory.

  Written as an unconditional DELETE ... WHERE rather than a read-then-delete: when the
  admin disabled `on_this_day` for the pass, or retention already removed the row, there is simply
  nothing to match. That keeps correctness independent of whether the on-this-day loop has
  run for the day — it only decides whether this has any effect. (In practice it always
  has: the on-this-day loop writes up to 3 days ahead and runs first inside the same lock,
  so the row exists before any rule for that day is evaluated.)
  */
  @GenerateSql({ params: [{ albumId: DummyValue.UUID, year: DummyValue.NUMBER, showAt: DummyValue.DATE }] })
  async deleteOnThisDay({ albumId, year, showAt }: { albumId: string; year: number; showAt: Date }) {
    await this.db
      .deleteFrom('memory')
      .where('albumId', '=', albumId)
      .where('type', '=', MemoryType.OnThisDay)
      .where('isSaved', '=', false)
      .where('showAt', '=', showAt)
      .where(sql<string>`memory.data->>'year'`, '=', String(year))
      .execute();
  }

  @GenerateSql({ params: [DummyValue.UUID, DummyValue.STRING, DummyValue.STRING] })
  async hasRuleMemory(albumId: string, ruleId: string, dedupeKey: string) {
    const result = await this.db
      .selectFrom('memory')
      .select('id')
      .where('albumId', '=', albumId)
      .where('type', '=', MemoryType.Rule)
      .where(sql<string>`memory.data->>'ruleId'`, '=', ruleId)
      .where(sql<string>`memory.data->>'dedupeKey'`, '=', dedupeKey)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();

    return !!result;
  }

  /**
  Rule memories of one album visible at `at` — the per-album daily cap (`RULE_DAILY_LIMIT` in
  rule-memory.service.ts). Same window the generation-time dedupe read used before the album rebuild
  (`MemoryRepository.search(ownerId, { type: Rule, for: at })`): `showAt` null or at/before `at`,
  `hideAt` null or at/after `at`, not deleted.
  */
  @GenerateSql({ params: [DummyValue.UUID, DummyValue.DATE] })
  async countRuleMemories(albumId: string, at: Date): Promise<number> {
    const row = await this.db
      .selectFrom('memory')
      .select(sql<number>`count(*)::int`.as('count'))
      .where('memory.albumId', '=', albumId)
      .where('memory.type', '=', MemoryType.Rule)
      .where('memory.deletedAt', 'is', null)
      .where((eb) => eb.or([eb('memory.showAt', 'is', null), eb('memory.showAt', '<=', at)]))
      .where((eb) => eb.or([eb('memory.hideAt', 'is', null), eb('memory.hideAt', '>=', at)]))
      .executeTakeFirst();

    return row?.count ?? 0;
  }

  /**
  Recent rule memories of one album, newest `memoryAt` first — `recent_trip` keeps its 30-day per-place
  cooldown from these. Replaces `MemoryRepository.search(ownerId, { type: Rule, size: 20, order: Random })`
  now that memories belong to albums; only memories already showing (`showAt` null or at/before now) count,
  as the search builder's #486 default did.
  */
  @GenerateSql({ params: [DummyValue.UUID] })
  getRecentRuleMemories(albumId: string) {
    const now = asLocalTime(DateTime.now());
    return this.db
      .selectFrom('memory')
      .select(['memory.data', 'memory.memoryAt'])
      .where('memory.albumId', '=', albumId)
      .where('memory.type', '=', MemoryType.Rule)
      .where('memory.deletedAt', 'is', null)
      .where((eb) => eb.or([eb('memory.showAt', 'is', null), eb('memory.showAt', '<=', now)]))
      .orderBy('memory.memoryAt', 'desc')
      .limit(20)
      .execute();
  }
}
