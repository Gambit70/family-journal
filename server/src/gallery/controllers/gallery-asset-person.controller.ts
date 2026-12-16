import { Body, Controller, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { ApiTag } from 'src/enum.js';
import { AlbumPersonResponseDto, SetAssetPeopleDto } from 'src/gallery/dtos/album-person.dto.js';
import { AlbumPersonService } from 'src/gallery/services/album-person.service.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';
import { UUIDParamDto } from 'src/validation.js';

// The tag side of album people (album-people-plan-2026-12-16): `PUT /assets/:id/people`. The guard
// only requires a session; AlbumPersonService checks that the caller may add to an album holding the
// memory (album owner/editor, or a space editor with the album linked) — upstream's AssetUpdate is the
// asset owner only, which would wrongly keep an album editor from tagging someone else's upload.
@ApiTags(ApiTag.Assets)
@Controller('assets')
export class GalleryAssetPersonController {
  constructor(private service: AlbumPersonService) {}

  @Put(':id/people')
  @Authenticated()
  @Endpoint({
    summary: 'Set the album people tagged on a memory',
    description:
      "Replaces the memory's tags with the given album people; an empty list clears them. Each person must belong to an album the memory is in that the caller may edit. Returns the resulting tags.",
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  setAssetPeople(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDParamDto,
    @Body() dto: SetAssetPeopleDto,
  ): Promise<AlbumPersonResponseDto[]> {
    return this.service.setAssetPeople(auth, id, dto);
  }
}
