import { CreateDateColumn, ForeignKeyColumn, Table, Timestamp, type Generated } from '@immich/sql-tools';
import { AlbumPersonTable } from 'src/schema/tables/album-person.table.js';
import { AssetTable } from 'src/schema/tables/asset.table.js';

// A tag: the album people a memory carries (album-people-plan-2026-12-16). personId points at
// album_person — the album's own list — never at Immich's face-based person. Deleting the asset or
// the person deletes the tag. PK (assetId, personId), deliberately assetId-leading — the dominant
// read is "the people on this memory". Matches migration 1800200000000-AddAlbumPersonTables.
@Table('asset_person')
export class AssetPersonTable {
  @ForeignKeyColumn(() => AssetTable, { onDelete: 'CASCADE', onUpdate: 'CASCADE', primary: true, index: false })
  assetId!: string;

  @ForeignKeyColumn(() => AlbumPersonTable, { onDelete: 'CASCADE', onUpdate: 'CASCADE', primary: true })
  personId!: string;

  @CreateDateColumn()
  createdAt!: Generated<Timestamp>;
}
