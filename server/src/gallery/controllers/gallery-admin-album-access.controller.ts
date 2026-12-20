import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { ApiTag, Permission } from 'src/enum.js';
import {
  AdminAlbumOptionDto,
  AdminUserAlbumParamDto,
  AdminUserAlbumResponseDto,
  SetAdminUserAlbumDto,
} from 'src/gallery/dtos/admin-album-access.dto.js';
import { AdminAlbumAccessService } from 'src/gallery/services/admin-album-access.service.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';
import { UUIDParamDto } from 'src/validation.js';

// Admin album access (2026-12-20): the admin user record's album list. Admin-only routes — the stock
// album endpoints require the album owner or an editor (Permission.AlbumShare), so an admin managing
// an album they do not own needs these. Routes live under literals-plus-params (`:id/albums`,
// `:id/albums/:albumId`) so they collide with no upstream `admin/users` route.
@ApiTags(ApiTag.UsersAdmin)
@Controller('admin/users')
export class GalleryAdminAlbumAccessController {
  constructor(private service: AdminAlbumAccessService) {}

  @Get(':id/albums')
  @Authenticated({ permission: Permission.AdminUserRead, admin: true })
  @Endpoint({
    summary: 'List the albums of a user',
    description:
      "Every live album with this user's role in it, or a null role where the user has no access. Admin only.",
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  getAdminUserAlbums(@Auth() auth: AuthDto, @Param() { id }: UUIDParamDto): Promise<AdminUserAlbumResponseDto[]> {
    return this.service.list(auth, id);
  }

  @Put(':id/albums/:albumId')
  @Authenticated({ permission: Permission.AdminUserUpdate, admin: true })
  @Endpoint({
    summary: 'Give a user access to an album',
    description:
      "Adds the user to the album with the given role (Editor by default), or changes the role they already have. Refuses to demote an album's last owner. Admin only.",
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  setAdminUserAlbum(
    @Auth() auth: AuthDto,
    @Param() { id, albumId }: AdminUserAlbumParamDto,
    @Body() dto: SetAdminUserAlbumDto,
  ): Promise<AdminUserAlbumResponseDto> {
    return this.service.setRole(auth, id, albumId, dto);
  }

  @Delete(':id/albums/:albumId')
  @Authenticated({ permission: Permission.AdminUserUpdate, admin: true })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Remove a user from an album',
    description: "Removes the user's access to the album. Refuses to remove an album's last owner. Admin only.",
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  removeAdminUserAlbum(@Auth() auth: AuthDto, @Param() { id, albumId }: AdminUserAlbumParamDto): Promise<void> {
    return this.service.remove(auth, id, albumId);
  }
}

// Every live album by name, for the "Album access" picker on the Create user form (there is no user
// to ask about yet). Admin only.
@ApiTags(ApiTag.UsersAdmin)
@Controller('admin/albums')
export class GalleryAdminAlbumListController {
  constructor(private service: AdminAlbumAccessService) {}

  @Get()
  @Authenticated({ permission: Permission.AdminUserRead, admin: true })
  @Endpoint({
    summary: 'List albums for the admin album picker',
    description: 'Every live album (id and name). Admin only.',
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  getAdminAlbums(@Auth() auth: AuthDto): Promise<AdminAlbumOptionDto[]> {
    return this.service.listAll(auth);
  }
}
