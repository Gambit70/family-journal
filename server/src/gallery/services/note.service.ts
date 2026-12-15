import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { Asset } from 'src/database.js';
import { AssetMediaResponseDto, AssetMediaStatus } from 'src/dtos/asset-media-response.dto.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { AssetType, AssetVisibility, ChecksumAlgorithm, Permission } from 'src/enum.js';
import { CreateNoteDto } from 'src/gallery/dtos/note.dto.js';
import { BaseService } from 'src/services/base.service.js';
import { isAssetChecksumConstraint } from 'src/utils/database.js';

@Injectable()
export class NoteService extends BaseService {
  /**
  Create a note inside an album (2026-12-15 note-asset-type plan). A note is an asset row of type NOTE —
  the only thing an album can hold — with no file on disk: `originalPath` is a synthetic marker that is
  never opened (every file-driven job excludes NOTE, and the media endpoints refuse it), and the body
  lives in `asset_exif.description`, the caption field. The checksum is sha1("<date>\n<text>"), so the
  same text on the same date by the same owner is a duplicate rather than a second note. No job is
  queued: nothing about a note needs metadata extraction, thumbnails or ML.
  */
  async createNote(auth: AuthDto, albumId: string, dto: CreateNoteDto): Promise<AssetMediaResponseDto> {
    await this.requireAccess({ auth, permission: Permission.AlbumAssetCreate, ids: [albumId] });
    await this.requireAccess({ auth, permission: Permission.AssetUpload, ids: [auth.user.id] });

    const takenAt = dto.takenAt ?? new Date();
    const day = takenAt.toISOString().slice(0, 10);
    const checksum = createHash('sha1').update(`${day}\n${dto.text}`, 'utf8').digest();

    const duplicateId = await this.assetRepository.getUploadAssetIdByChecksum(auth.user.id, checksum);
    if (duplicateId) {
      return { id: duplicateId, status: AssetMediaStatus.DUPLICATE };
    }

    let asset: Asset;
    try {
      asset = await this.assetRepository.create({
        ownerId: auth.user.id,
        libraryId: null,
        type: AssetType.Note,
        originalPath: `note/${randomUUID()}`,
        originalFileName: `note-${day}.txt`,
        checksum,
        checksumAlgorithm: ChecksumAlgorithm.sha1File,
        fileCreatedAt: takenAt,
        fileModifiedAt: takenAt,
        localDateTime: takenAt,
        visibility: AssetVisibility.Timeline,
      });
    } catch (error) {
      if (isAssetChecksumConstraint(error)) {
        const existingId = await this.assetRepository.getUploadAssetIdByChecksum(auth.user.id, checksum);
        if (existingId) {
          return { id: existingId, status: AssetMediaStatus.DUPLICATE };
        }
      }
      throw error;
    }

    await this.assetRepository.upsertExif({
      exif: { assetId: asset.id, description: dto.text, fileSizeInByte: Buffer.byteLength(dto.text, 'utf8') },
      lockedPropertiesBehavior: 'override',
    });
    // The album link is written directly: albumService.addAssets would also make the note the album's
    // thumbnail asset, and a note has no thumbnail to show.
    await this.albumRepository.addAssetIds(albumId, [asset.id]);

    return { id: asset.id, status: AssetMediaStatus.CREATED };
  }
}
