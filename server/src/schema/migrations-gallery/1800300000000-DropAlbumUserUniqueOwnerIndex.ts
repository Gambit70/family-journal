import { Kysely, sql } from 'kysely';

// Multiple owners per album (owner decision 2026-12-20): an album may carry several owners, so the
// one-owner partial unique index `album_user_unique_owner` (created by upstream's
// 1776848612954-MigrateAlbumOwnerIdToAlbumUser) is dropped, and its sql-tools override row removed so
// the decorator-vs-database schema check stays clean. "At least one owner" is kept by the
// application (AlbumService.updateUser / removeUser refuse to demote or remove the last owner) and by
// the album_user_delete trigger, which deletes an album whose last owner row is deleted.
export async function up(db: Kysely<any>): Promise<void> {
  await sql`DROP INDEX IF EXISTS "album_user_unique_owner";`.execute(db);
  await sql`DELETE FROM "migration_overrides" WHERE "name" = 'index_album_user_unique_owner';`.execute(db);
}

// Reverting restores the single-owner constraint. It fails if an album has more than one owner —
// demote the extra owners first.
export async function down(db: Kysely<any>): Promise<void> {
  await sql`CREATE UNIQUE INDEX "album_user_unique_owner" ON "album_user" ("albumId") WHERE (role = 'owner');`.execute(
    db,
  );
  await sql`INSERT INTO "migration_overrides" ("name", "value") VALUES ('index_album_user_unique_owner', '{"type":"index","name":"album_user_unique_owner","sql":"CREATE UNIQUE INDEX \\"album_user_unique_owner\\" ON \\"album_user\\" (\\"albumId\\") WHERE (role = ''owner'');"}'::jsonb);`.execute(
    db,
  );
}
