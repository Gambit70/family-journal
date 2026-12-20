import { BadRequestException, Injectable } from '@nestjs/common';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { AlbumUserRole } from 'src/enum.js';
import {
  AdminAlbumOptionDto,
  AdminUserAlbumResponseDto,
  SetAdminUserAlbumDto,
} from 'src/gallery/dtos/admin-album-access.dto.js';
import { BaseService } from 'src/services/base.service.js';
import { findOrFail } from 'src/utils/misc.js';

/**
Admin album access (2026-12-20, owner decisions): the admin — and only the admin — manages which
albums a user can open from the user's record in Administration → Users. The rows are the same
`album_user` rows the album's own Options dialog edits. Album rules still hold: every album keeps
one owner, so its last owner cannot be removed or demoted. Adding or changing a member works on any
album, including one owned by someone else (the stock album endpoints require the album owner or an
editor, which an admin is not).
*/
@Injectable()
export class AdminAlbumAccessService extends BaseService {
  /** Every live album with this user's role, or null where the user has no access. */
  async list(auth: AuthDto, userId: string): Promise<AdminUserAlbumResponseDto[]> {
    await this.requireUser(userId);
    const albums = await this.adminAlbumAccessRepository.listAlbumsForUser(userId);
    return albums.map((album) => ({ albumId: album.albumId, albumName: album.albumName, role: album.role ?? null }));
  }

  /** Every live album, for the picker on the Create user form. */
  async listAll(auth: AuthDto): Promise<AdminAlbumOptionDto[]> {
    return this.adminAlbumAccessRepository.listAllAlbums();
  }

  /** Give the user access to an album (Editor by default), or change the role they already have. */
  async setRole(
    auth: AuthDto,
    userId: string,
    albumId: string,
    dto: SetAdminUserAlbumDto,
  ): Promise<AdminUserAlbumResponseDto> {
    await this.requireUser(userId);
    const album = await this.requireAlbum(albumId);
    const role = dto.role ?? AlbumUserRole.Editor;

    const membership = await this.adminAlbumAccessRepository.getMembership(albumId, userId);
    if (membership) {
      if (membership.role === AlbumUserRole.Owner && role !== AlbumUserRole.Owner) {
        await this.assertAnotherOwner(albumId);
      }
      if (membership.role !== role) {
        await this.albumUserRepository.update({ albumId, userId }, { role });
      }
    } else {
      await this.albumUserRepository.create({ albumId, userId, role });
      await this.eventRepository.emit('AlbumInvite', { id: albumId, userId, senderName: auth.user.name });
    }

    return { albumId: album.id, albumName: album.albumName, role };
  }

  /** Remove the user's access to an album. The album's last owner cannot be removed. */
  async remove(auth: AuthDto, userId: string, albumId: string): Promise<void> {
    await this.requireUser(userId);
    await this.requireAlbum(albumId);
    const membership = await this.adminAlbumAccessRepository.getMembership(albumId, userId);
    if (!membership) {
      throw new BadRequestException('Album not shared with user');
    }
    if (membership.role === AlbumUserRole.Owner) {
      await this.assertAnotherOwner(albumId);
    }
    await this.albumUserRepository.delete({ albumId, userId });
  }

  private async assertAnotherOwner(albumId: string): Promise<void> {
    const owners = await this.adminAlbumAccessRepository.countOwners(albumId);
    if (owners <= 1) {
      throw new BadRequestException('Cannot remove the last album owner');
    }
  }

  /** A deactivated user can still be managed here (withDeleted); the access is dormant until restored. */
  private async requireUser(userId: string): Promise<void> {
    await findOrFail(() => this.userRepository.get(userId, { withDeleted: true }), 'User');
  }

  private async requireAlbum(albumId: string) {
    return findOrFail(() => this.albumRepository.getById(albumId), 'Album');
  }
}
