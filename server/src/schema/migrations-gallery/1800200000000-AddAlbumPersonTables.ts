import { Kysely, sql } from 'kysely';

// Album people (album-people-plan-2026-12-16): a per-album list of names, and the tags a memory
// carries from that list. "Person" here is a label on an album — not a user account and not
// Immich's face-based person table. Deleting an album removes its people; deleting a person
// removes its tags (the UI warns the owner that this cannot be undone); deleting an asset removes
// its tags. No audit/tombstone tables: these are not synced entities and the mobile app is not in use.
export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    CREATE TABLE "album_person" (
      "id"        uuid NOT NULL DEFAULT immich_uuid_v7(),
      "albumId"   uuid NOT NULL REFERENCES "album" ("id") ON UPDATE CASCADE ON DELETE CASCADE,
      "name"      character varying NOT NULL,
      "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
      CONSTRAINT "album_person_pkey" PRIMARY KEY ("id")
    );
  `.execute(db);
  await sql`CREATE INDEX "album_person_albumId_idx" ON "album_person" ("albumId");`.execute(db);
  await sql`CREATE UNIQUE INDEX "album_person_albumId_name_key" ON "album_person" ("albumId", "name");`.execute(db);

  await sql`
    CREATE TABLE "asset_person" (
      "assetId"   uuid NOT NULL REFERENCES "asset" ("id") ON UPDATE CASCADE ON DELETE CASCADE,
      "personId"  uuid NOT NULL REFERENCES "album_person" ("id") ON UPDATE CASCADE ON DELETE CASCADE,
      "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
      CONSTRAINT "asset_person_pkey" PRIMARY KEY ("assetId", "personId")
    );
  `.execute(db);
  await sql`CREATE INDEX "asset_person_personId_idx" ON "asset_person" ("personId");`.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`DROP TABLE IF EXISTS "asset_person";`.execute(db);
  await sql`DROP TABLE IF EXISTS "album_person";`.execute(db);
}
