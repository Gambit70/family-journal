import { Injectable } from '@nestjs/common';
import { Kysely } from 'kysely';
import { InjectKysely } from 'nestjs-kysely';
import { DummyValue, GenerateSql } from 'src/decorators.js';
import { DB } from 'src/schema/index.js';

// Album people (album-people-plan-2026-12-16): a per-album list of names (album_person) and the tags
// a memory carries from that list (asset_person). "Person" here is never Immich's face-based person.
@Injectable()
export class AlbumPersonRepository {
  constructor(@InjectKysely() private db: Kysely<DB>) {}

  @GenerateSql({ params: [DummyValue.UUID] })
  getByAlbumId(albumId: string) {
    return this.db
      .selectFrom('album_person')
      .select(['id', 'name'])
      .where('albumId', '=', albumId)
      .orderBy('createdAt', 'asc')
      .orderBy('name', 'asc')
      .execute();
  }

  @GenerateSql({ params: [DummyValue.UUID, DummyValue.UUID] })
  getById(albumId: string, personId: string) {
    return this.db
      .selectFrom('album_person')
      .select(['id', 'name'])
      .where('id', '=', personId)
      .where('albumId', '=', albumId)
      .executeTakeFirst();
  }

  @GenerateSql({ params: [[DummyValue.UUID]] })
  getByIds(personIds: string[]) {
    if (personIds.length === 0) {
      return Promise.resolve([]);
    }

    return this.db.selectFrom('album_person').select(['id', 'name', 'albumId']).where('id', 'in', personIds).execute();
  }

  async create(albumId: string, name: string) {
    return this.db
      .insertInto('album_person')
      .values({ albumId, name })
      .returning(['id', 'name'])
      .executeTakeFirstOrThrow();
  }

  async update(personId: string, name: string): Promise<void> {
    await this.db.updateTable('album_person').set({ name }).where('id', '=', personId).execute();
  }

  /** Deletes the person; its tags go with it through asset_person's ON DELETE CASCADE. */
  async remove(personId: string): Promise<void> {
    await this.db.deleteFrom('album_person').where('id', '=', personId).execute();
  }

  /** The live albums an asset is in — soft-deleted albums excluded. */
  @GenerateSql({ params: [DummyValue.UUID] })
  getAlbumIdsForAsset(assetId: string) {
    return this.db
      .selectFrom('album_asset')
      .innerJoin('album', 'album.id', 'album_asset.albumId')
      .select('album_asset.albumId')
      .where('album_asset.assetId', '=', assetId)
      .where('album.deletedAt', 'is', null)
      .execute();
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  getByAssetId(assetId: string) {
    return this.db
      .selectFrom('asset_person')
      .innerJoin('album_person', 'album_person.id', 'asset_person.personId')
      .select(['album_person.id', 'album_person.name'])
      .where('asset_person.assetId', '=', assetId)
      .orderBy('album_person.createdAt', 'asc')
      .orderBy('album_person.name', 'asc')
      .execute();
  }

  /** Replaces an asset's tag set in one transaction: delete its rows, then insert the new ones. */
  async setAssetPeople(assetId: string, personIds: string[]): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx.deleteFrom('asset_person').where('assetId', '=', assetId).execute();
      if (personIds.length > 0) {
        await trx
          .insertInto('asset_person')
          .values(personIds.map((personId) => ({ assetId, personId })))
          .execute();
      }
    });
  }
}
