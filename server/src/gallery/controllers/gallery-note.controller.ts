import { Body, Controller, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import { AssetMediaResponseDto } from 'src/dtos/asset-media-response.dto.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { ApiTag, Permission } from 'src/enum.js';
import { CreateNoteDto } from 'src/gallery/dtos/note.dto.js';
import { NoteService } from 'src/gallery/services/note.service.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';
import { UUIDParamDto } from 'src/validation.js';

// Mounted before AlbumController (see src/gallery/index.ts). `POST /albums/:id/notes` is a new route, so it
// does not collide with any upstream album route.
@ApiTags(ApiTag.Albums)
@Controller('albums')
export class GalleryNoteController {
  constructor(private service: NoteService) {}

  @Post(':id/notes')
  @Authenticated({ permission: Permission.AlbumAssetCreate })
  @Endpoint({
    summary: 'Create a note in an album',
    description:
      'Creates a text-only memory (asset type NOTE) owned by the caller and places it in the album. The same text on the same date by the same owner is reported as a duplicate instead of being created again.',
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  createNote(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDParamDto,
    @Body() dto: CreateNoteDto,
  ): Promise<AssetMediaResponseDto> {
    return this.service.createNote(auth, id, dto);
  }
}
