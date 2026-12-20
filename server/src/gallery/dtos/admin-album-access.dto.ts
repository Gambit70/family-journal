import { createZodDto } from 'nestjs-zod';
import z from 'zod';
import { AlbumUserRole, AlbumUserRoleSchema } from 'src/enum.js';

// Admin album access (2026-12-20): from the user's record in Administration → Users the admin sees
// every live album with this user's role (null = no access) and adds, changes or removes it. These
// are the same `album_user` rows the album's own Options dialog edits — the two views always agree.

export const AdminUserAlbumResponseSchema = z
  .object({
    albumId: z.uuid().describe('Album ID'),
    albumName: z.string().describe('Album name'),
    role: AlbumUserRoleSchema.nullable().describe("The user's role in the album, or null when the user has no access"),
  })
  .meta({ id: 'AdminUserAlbumResponseDto' });

export const AdminAlbumOptionSchema = z
  .object({
    albumId: z.uuid().describe('Album ID'),
    albumName: z.string().describe('Album name'),
  })
  .meta({ id: 'AdminAlbumOptionDto' });

export const SetAdminUserAlbumSchema = z
  .object({
    role: AlbumUserRoleSchema.default(AlbumUserRole.Editor).optional().describe('Role the user gets in the album'),
  })
  .meta({ id: 'SetAdminUserAlbumDto' });

const AdminUserAlbumParamSchema = z.object({
  id: z.uuid().describe('User ID'),
  albumId: z.uuid().describe('Album ID'),
});

export class AdminUserAlbumResponseDto extends createZodDto(AdminUserAlbumResponseSchema) {}
export class AdminAlbumOptionDto extends createZodDto(AdminAlbumOptionSchema) {}
export class SetAdminUserAlbumDto extends createZodDto(SetAdminUserAlbumSchema) {}
export class AdminUserAlbumParamDto extends createZodDto(AdminUserAlbumParamSchema) {}
