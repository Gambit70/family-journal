import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { describe, expect, it } from 'vitest';
import { withTimeBucketAssetFilters } from 'src/gallery/utils/time-bucket-filter.js';
import type { DB } from 'src/schema/index.js';

// Offline Kysely — compiles SQL without executing it. No DB connection needed.
const offlineKysely = () =>
  new Kysely<DB>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });

const compileTimeBucketFilters = (options: Record<string, unknown>) =>
  withTimeBucketAssetFilters(offlineKysely().selectFrom('asset').select('asset.id'), options as any).compile().sql;

const compileTimeBucketFiltersFull = (options: Record<string, unknown>) =>
  withTimeBucketAssetFilters(offlineKysely().selectFrom('asset').select('asset.id'), options as any).compile();

describe('withTimeBucketAssetFilters album filters', () => {
  it('filters timeline assets to album members when isInAlbum is true', () => {
    const sql = compileTimeBucketFilters({ isInAlbum: true });

    expect(sql).toContain('"album_asset"');
    expect(sql).toContain('exists');
    expect(sql).not.toContain('not exists');
    expect(sql).toContain('"album_asset"."assetId" = "asset"."id"');
  });

  it('filters timeline assets to non-album members when isNotInAlbum is true', () => {
    const sql = compileTimeBucketFilters({ isNotInAlbum: true });

    expect(sql).toContain('"album_asset"');
    expect(sql).toContain('not exists');
  });

  it('omits the album predicate when isInAlbum is false', () => {
    const sql = compileTimeBucketFilters({ isInAlbum: false });

    expect(sql).not.toContain('"album_asset"');
  });
});

describe('withTimeBucketAssetFilters album people filter (Phase C)', () => {
  const albumPersonId = '01a28595-44e9-740f-88cb-dc4e6561b413';

  it('narrows to assets tagged with an album person when albumPersonIds is set', () => {
    const { sql, parameters } = compileTimeBucketFiltersFull({ albumPersonIds: [albumPersonId] });

    expect(sql).toContain('exists');
    expect(sql).toContain('from "asset_person"');
    expect(sql).toContain('"asset_person"."assetId" = "asset"."id"');
    expect(sql).toContain('"asset_person"."personId" = any(');
    expect(parameters.join(',')).toContain(albumPersonId);
  });

  it('omits the predicate when albumPersonIds is absent or empty', () => {
    expect(compileTimeBucketFilters({})).not.toContain('"asset_person"');
    expect(compileTimeBucketFilters({ albumPersonIds: [] })).not.toContain('"asset_person"');
  });
});

describe('withTimeBucketAssetFilters text filters', () => {
  it('filters by originalFileName with an accent-insensitive ilike and no asset_exif join', () => {
    const sql = compileTimeBucketFilters({ originalFileName: 'vacation' });

    expect(sql).toContain('f_unaccent');
    expect(sql).toContain('"originalFileName"');
    expect(sql.toLowerCase()).toContain('ilike');
    expect(sql).not.toContain('"asset_exif"');
  });

  it('filters by description via an asset_exif join + accent-insensitive ilike', () => {
    const sql = compileTimeBucketFilters({ description: 'birthday' });

    expect(sql).toContain('"asset_exif"');
    expect(sql).toContain('f_unaccent');
    expect(sql.toLowerCase()).toContain('ilike');
  });

  it('reuses a single asset_exif join when description is combined with camera/location filters', () => {
    const sql = compileTimeBucketFilters({ description: 'x', city: 'Paris', make: 'Canon' });

    const joinCount = (sql.match(/inner join "asset_exif"/g) ?? []).length;
    expect(joinCount).toBe(1);
  });

  it('filters by ocr via an ocr_search join + trigram match', () => {
    const sql = compileTimeBucketFilters({ ocr: 'invoice' });

    expect(sql).toContain('"ocr_search"');
    expect(sql).toContain('%>>');
  });

  it('omits text predicates and joins when no text filter is set', () => {
    const sql = compileTimeBucketFilters({});

    expect(sql.toLowerCase()).not.toContain('ilike');
    expect(sql).not.toContain('"ocr_search"');
    expect(sql).not.toContain('"originalFileName"');
  });
});

describe('withTimeBucketAssetFilters text filters escape LIKE wildcards', () => {
  it('escapes %, _ and backslash in originalFileName so they match literally', () => {
    const { sql, parameters } = compileTimeBucketFiltersFull({ originalFileName: String.raw`IMG_50%\x` });

    // ilike pattern must declare a custom escape char so the escapes are honoured
    expect(sql.toLowerCase()).toContain('escape');
    // the bound value is escaped: _ -> \_, % -> \%, \ -> \\
    expect(parameters).toContain(String.raw`IMG\_50\%\\x`);
  });

  it('escapes %, _ and backslash in description so they match literally', () => {
    const { sql, parameters } = compileTimeBucketFiltersFull({ description: '100%_done' });

    expect(sql.toLowerCase()).toContain('escape');
    expect(parameters).toContain(String.raw`100\%\_done`);
  });
});

// #763 E10 — the SQL half of the access-revocation invariant. `asset_favorite` rows survive
// access loss by design (spec §5.2), so a favorite-filtered timeline is only safe because the
// favorite predicate is ANDed with an RBAC scope that is recomputed from live membership each
// request: the timelineSpaceIds arm when the caller has member-spaces, a bare
// `asset.ownerId = ...` when they no longer do. Behaviour is pinned end-to-end in
// test/medium/specs/services/favorite-access-revocation.medium.spec.ts; these compile-only
// assertions catch the same regression in the unit job, without a database.
describe('withTimeBucketAssetFilters favorite scoping (#763 E10)', () => {
  const CALLER = '00000000-0000-0000-0000-000000000000';
  const SPACE = '11111111-1111-1111-1111-111111111111';

  it('scopes a favorite-filtered timeline to owned assets when the caller has no member-spaces', () => {
    const sql = compileTimeBucketFilters({ isFavorite: true, userIds: [CALLER], authUserId: CALLER });

    // The favorite predicate is present...
    expect(sql).toContain('"asset_favorite"');
    // ...but never alone: without timelineSpaceIds the only reachable rows are the caller's own,
    // so a lingering overlay row on someone else's asset cannot surface it.
    expect(sql).toContain('"asset"."ownerId" = any');
    expect(sql).not.toContain('"shared_space_asset"');
  });

  it('widens to the space arm only while member-spaces are supplied', () => {
    const sql = compileTimeBucketFilters({
      isFavorite: true,
      userIds: [CALLER],
      authUserId: CALLER,
      timelineSpaceIds: [SPACE],
    });

    expect(sql).toContain('"asset_favorite"');
    expect(sql).toContain('"shared_space_asset"');
  });
});

// Favorites alignment (owner, 2026-12-21): the Favorites screen confines its hearts to memories in
// the albums the caller can access — album_user membership, or a space-linked album of a space the
// caller belongs to. Compile-only: the predicate mirrors AlbumRepository.getByAssetId.
describe('withTimeBucketAssetFilters accessible-album confinement (Favorites alignment)', () => {
  const CALLER = '00000000-0000-0000-4000-800000000000';

  it('confines the favourites timeline to albums the caller can access', () => {
    const sql = compileTimeBucketFilters({
      isFavorite: true,
      inAccessibleAlbums: true,
      userIds: [CALLER],
      authUserId: CALLER,
    });

    // a direct album share (album_user), on a live album, by album membership row...
    expect(sql).toContain('"album_user"');
    expect(sql).toContain('"album_asset"."assetId" = "asset"."id"');
    expect(sql).toContain('"album"."deletedAt" is null');
    // ...or an album linked into a space the caller belongs to (space membership + visibility gate)
    expect(sql).toContain('"shared_space_album"');
    expect(sql).toContain('"shared_space_member"');
    expect(sql).toMatch(/"asset"\."visibility" in \(\$\d+,\s*\$\d+\)/);
    // the heart itself is still the caller's own overlay row
    expect(sql).toContain('"asset_favorite"');
  });

  it('admits album-accessible assets through the scope arm too, not only confines', () => {
    const sql = compileTimeBucketFilters({
      isFavorite: true,
      inAccessibleAlbums: true,
      userIds: [CALLER],
      authUserId: CALLER,
    });

    // Two album_user predicates: the scope arm that lets another member's shared-album asset in,
    // and the confinement that drops everything outside accessible albums.
    expect((sql.match(/"album_user"/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('fails closed when there is no viewer to resolve the album membership for', () => {
    const sql = compileTimeBucketFilters({ isFavorite: true, inAccessibleAlbums: true });

    expect(sql).toContain('false');
    expect(sql).not.toContain('"album_user"');
  });

  it('omits the confinement when the flag is absent', () => {
    const sql = compileTimeBucketFilters({ isFavorite: true, userIds: [CALLER], authUserId: CALLER });

    expect(sql).not.toContain('"album_user"');
  });
});
