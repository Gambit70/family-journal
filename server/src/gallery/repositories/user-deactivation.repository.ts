import { Injectable } from '@nestjs/common';
import { Kysely } from 'kysely';
import { InjectKysely } from 'nestjs-kysely';
import { DummyValue, GenerateSql } from 'src/decorators.js';
import { AlbumUserRole } from 'src/enum.js';
import { DB } from 'src/schema/index.js';

// Deactivate instead of delete (2026-12-19). Removing an account is a DEACTIVATION: the account can no
// longer sign in, but its memories keep their author credit and stay in their albums (`asset.ownerId`
// is ON DELETE CASCADE, so a hard delete would take them out of every album). One rule can stop a
// deactivation — the album-ownership invariant (briefing §3 invariant 4): an album must always have an
// owner, so an account that is the only owner of an album cannot be deactivated until another owner is
// assigned or the album is deleted.
@Injectable()
export class UserDeactivationRepository {
  constructor(@InjectKysely() private db: Kysely<DB>) {}

  /**
  The live albums the user owns where no other owner exists — deactivating them would strand those
  albums. With one owner per album today (`album_user_unique_owner`) this is every album the user
  owns; once an album may carry several owners, a co-owned album stops blocking.
  */
  @GenerateSql({ params: [DummyValue.UUID] })
  getSoleOwnedAlbums(userId: string) {
    return this.db
      .selectFrom('album_user')
      .innerJoin('album', (join) => join.onRef('album.id', '=', 'album_user.albumId').on('album.deletedAt', 'is', null))
      .select(['album.id', 'album.albumName'])
      .where('album_user.userId', '=', userId)
      .where('album_user.role', '=', AlbumUserRole.Owner)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('album_user as co_owner')
              .select(eb.lit(1).as('exists'))
              .whereRef('co_owner.albumId', '=', 'album_user.albumId')
              .whereRef('co_owner.userId', '<>', 'album_user.userId')
              .where('co_owner.role', '=', AlbumUserRole.Owner),
          ),
        ),
      )
      .orderBy('album.albumName', 'asc')
      .execute();
  }
}
