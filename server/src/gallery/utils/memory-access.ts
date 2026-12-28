import { type ExpressionBuilder } from 'kysely';
import { DB } from 'src/schema/index.js';

/**
Gallery fork (owner, 2026-12-28, album memories C): a memory belongs to an ALBUM (`memory.albumId`) and is
visible to everyone in that album's `album_user` list — every role counts, the owner has a row too — exactly
the way the generation passes pick their memories (`AlbumRepository.getMemoryGenerationTargets`). A
soft-deleted album hides its memories. Replaces upstream's owner / partner / space arms: memories are album
memories now, spaces are not used, and a legacy row with no `albumId` is visible to nobody (the Stage E wipe
removes those).
*/
export const memoryAccessibleTo = (eb: ExpressionBuilder<DB, 'memory'>, userId: string) =>
  eb.exists(
    eb
      .selectFrom('album_user')
      .innerJoin('album', (join) => join.onRef('album.id', '=', 'album_user.albumId').on('album.deletedAt', 'is', null))
      .select(eb.lit(1).as('exists'))
      .whereRef('album_user.albumId', '=', 'memory.albumId')
      .where('album_user.userId', '=', userId),
  );
