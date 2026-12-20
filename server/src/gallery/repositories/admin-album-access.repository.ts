import { Injectable } from '@nestjs/common';
import { Kysely } from 'kysely';
import { InjectKysely } from 'nestjs-kysely';
import { DummyValue, GenerateSql } from 'src/decorators.js';
import { AlbumUserRole } from 'src/enum.js';
import { DB } from 'src/schema/index.js';

// Admin album access (2026-12-20): reads behind the admin user record's album list. The writes go
// through the stock AlbumUserRepository (album_user rows), the same rows the album Options dialog
// edits.
@Injectable()
export class AdminAlbumAccessRepository {
  constructor(@InjectKysely() private db: Kysely<DB>) {}

  /**
  Every live album with the user's role in it (null when the user has no access) — one list serves
  both the card (rows with a role) and the "Add to album" picker (rows without one).
  */
  @GenerateSql({ params: [DummyValue.UUID] })
  listAlbumsForUser(userId: string) {
    return this.db
      .selectFrom('album')
      .leftJoin('album_user', (join) =>
        join.onRef('album_user.albumId', '=', 'album.id').on('album_user.userId', '=', userId),
      )
      .select(['album.id as albumId', 'album.albumName', 'album_user.role'])
      .where('album.deletedAt', 'is', null)
      .orderBy('album.albumName', 'asc')
      .orderBy('album.createdAt', 'asc')
      .execute();
  }

  /** Every live album, for the picker on the Create user form (before the user exists). */
  @GenerateSql()
  listAllAlbums() {
    return this.db
      .selectFrom('album')
      .select(['album.id as albumId', 'album.albumName'])
      .where('album.deletedAt', 'is', null)
      .orderBy('album.albumName', 'asc')
      .orderBy('album.createdAt', 'asc')
      .execute();
  }

  @GenerateSql({ params: [DummyValue.UUID, DummyValue.UUID] })
  getMembership(albumId: string, userId: string) {
    return this.db
      .selectFrom('album_user')
      .select(['role'])
      .where('albumId', '=', albumId)
      .where('userId', '=', userId)
      .executeTakeFirst();
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  async countOwners(albumId: string): Promise<number> {
    const { count } = await this.db
      .selectFrom('album_user')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('albumId', '=', albumId)
      .where('role', '=', AlbumUserRole.Owner)
      .executeTakeFirstOrThrow();
    return Number(count);
  }
}
