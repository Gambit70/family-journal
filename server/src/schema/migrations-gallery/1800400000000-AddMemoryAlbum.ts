import { Kysely, sql } from 'kysely';

// Album memories (owner decision 2026-12-26, album-memories plan Stage A): a memory belongs to its ALBUM
// — album membership is its visibility. `memory."albumId"` is the key, nullable only for the legacy
// personal rows (cleared and regenerated per album after the rebuild); deleting an album deletes its
// memories. `memory."ownerId"` stays as the user column the upstream table requires (the album's first
// owner at generation).
export async function up(db: Kysely<any>): Promise<void> {
  await sql`ALTER TABLE "memory" ADD COLUMN "albumId" uuid;`.execute(db);
  await sql`ALTER TABLE "memory" ADD CONSTRAINT "memory_albumId_fkey" FOREIGN KEY ("albumId") REFERENCES "album" ("id") ON DELETE CASCADE ON UPDATE CASCADE;`.execute(
    db,
  );
  await sql`CREATE INDEX "memory_albumId_idx" ON "memory" ("albumId");`.execute(db);
}

// Reverting drops the column (and with it the album link and the index).
export async function down(db: Kysely<any>): Promise<void> {
  await sql`ALTER TABLE "memory" DROP COLUMN IF EXISTS "albumId";`.execute(db);
}
