import {
  CompiledQuery,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from 'kysely';
import { AlbumRepository } from 'src/repositories/album.repository.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import type { DB } from 'src/schema/index.js';

/**
Album memories rebuild, stage A2 (album-memories-plan-2026-12-26): the generation pass runs against a real
Postgres in the medium suite — which is not run here — so the two queries it depends on are pinned offline.
Both end in `.execute()`, hence the DummyDriver + `log` recorder (same pattern as memory.repository.spec.ts):
the driver returns no rows, but the compiled statement is what the job actually sends.
*/
const queriesOf = (build: (db: Kysely<DB>) => Promise<unknown>) => {
  const queries: CompiledQuery[] = [];
  const db = new Kysely<DB>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (kysely: Kysely<DB>) => new PostgresIntrospector(kysely),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
    log: (event) => {
      if (event.level === 'query') {
        queries.push(event.query);
      }
    },
  });

  return build(db).then(() => queries.at(-1)!);
};

const albumId = '11111111-1111-4111-8111-111111111111';
const compileTargets = () => queriesOf((db) => new AlbumRepository(db).getMemoryGenerationTargets());
const compileOnThisDay = () =>
  queriesOf((db) => new AssetRepository(db).getByDayOfYearForAlbum(albumId, { year: 2026, month: 12, day: 27 }));

describe('album memory generation targets', () => {
  it('returns one row per live album: its first owner, and only albums that hold album_asset rows', async () => {
    const { sql, parameters } = await compileTargets();

    expect(sql).toContain('from "album"');
    expect(sql).toContain('"album_user"."role" = \'owner\'');
    expect(sql).toContain('"album"."deletedAt" is null');
    expect(sql).toContain('from "album_asset"');
    // One owner per album even though several owner rows are allowed, earliest album_user row first.
    expect(sql).toContain('distinct on ("album"."id")');
    expect(sql).toContain('order by "album"."id", "album_user"."createdAt" asc, "album_user"."userId" asc');
    // Nothing is scoped to a requesting user: the pass generates for every album.
    expect(parameters).toEqual([]);
  });
});

describe('AssetRepository.getByDayOfYearForAlbum', () => {
  it("pools the album photos, whoever uploaded them, instead of one user's", async () => {
    const { sql, parameters } = await compileOnThisDay();

    expect(sql).toContain('from "album_asset"');
    expect(sql).toContain('"album_asset"."assetId" = "asset"."id"');
    expect(sql).toContain('"album_asset"."albumId" = $');
    expect(parameters).toContain(albumId);
    expect(sql).not.toContain('"asset"."ownerId"');
  });

  it("keeps upstream's asset gates: timeline, a preview file and not deleted", async () => {
    const { sql, parameters } = await compileOnThisDay();

    expect(sql).toContain('"asset"."visibility" = $');
    expect(parameters).toContain('timeline');
    expect(sql).toContain('from "asset_file"');
    expect(sql).toContain('"asset"."deletedAt" is null');
  });
});
