import {
  Column,
  CreateDateColumn,
  ForeignKeyColumn,
  Index,
  PrimaryGeneratedColumn,
  Table,
  Timestamp,
  type Generated,
} from '@immich/sql-tools';
import { AlbumTable } from 'src/schema/tables/album.table.js';

// A name on one album's people list (album-people-plan-2026-12-16): a label for tagging memories,
// not a user account and not Immich's face-based person table. Managed by the album's owners;
// removing a row deletes its tags through asset_person's ON DELETE CASCADE. Matches migration
// 1800200000000-AddAlbumPersonTables.
@Table('album_person')
@Index({ name: 'album_person_albumId_name_key', columns: ['albumId', 'name'], unique: true })
export class AlbumPersonTable {
  @PrimaryGeneratedColumn()
  id!: Generated<string>;

  @ForeignKeyColumn(() => AlbumTable, { onDelete: 'CASCADE', onUpdate: 'CASCADE' })
  albumId!: string;

  @Column({ type: 'character varying' })
  name!: string;

  @CreateDateColumn()
  createdAt!: Generated<Timestamp>;
}
