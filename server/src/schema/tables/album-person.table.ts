import { Column, CreateDateColumn, ForeignKeyColumn, Index, Table, Timestamp, type Generated } from '@immich/sql-tools';
import { PrimaryGeneratedUuidV7Column } from 'src/decorators.js';
import { AlbumTable } from 'src/schema/tables/album.table.js';

// A name on one album's people list (album-people-plan-2026-12-16): a label for tagging memories,
// not a user account and not Immich's face-based person table. Managed by the album's owners;
// removing a row deletes its tags through asset_person's ON DELETE CASCADE. Matches migration
// 1800200000000-AddAlbumPersonTables.
@Table('album_person')
@Index({ name: 'album_person_albumId_name_key', columns: ['albumId', 'name'], unique: true })
export class AlbumPersonTable {
  // The schema-from-code default for a primary key is uuid_generate_v4(); the migration creates this
  // column with immich_uuid_v7() like every other table, so the v7 decorator is what keeps the drift
  // check clean.
  @PrimaryGeneratedUuidV7Column()
  id!: Generated<string>;

  @ForeignKeyColumn(() => AlbumTable, { onDelete: 'CASCADE', onUpdate: 'CASCADE' })
  albumId!: string;

  @Column({ type: 'character varying' })
  name!: string;

  @CreateDateColumn()
  createdAt!: Generated<Timestamp>;
}
