import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { describe, expect, it } from 'vitest';
import { withAnyAlbumPerson } from 'src/gallery/utils/database.js';
import type { DB } from 'src/schema/index.js';

// Offline Kysely — compiles the SQL without executing it (the same harness as search-query-shape.spec.ts).
const offlineKysely = () =>
  new Kysely<DB>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });

const compile = (personIds: string[]) =>
  withAnyAlbumPerson(offlineKysely().selectFrom('asset').select('asset.id'), personIds).compile();

const personId = '01a28595-44e9-740f-88cb-dc4e6561b413';

describe('withAnyAlbumPerson (album people filter, Phase C)', () => {
  it('adds an EXISTS over asset_person constrained to the asset row', () => {
    const { sql, parameters } = compile([personId]);

    expect(sql).toContain('exists');
    expect(sql).toContain('from "asset_person"');
    expect(sql).toContain('"asset_person"."assetId" = "asset"."id"');
    expect(sql).toContain('"asset_person"."personId" = any(');
    expect(parameters.join(',')).toContain(personId);
  });

  it('deduplicates repeated ids in the parameter', () => {
    const { parameters } = compile([personId, personId]);

    expect(parameters.join(',')).toBe(`{${personId}}`);
  });
});
