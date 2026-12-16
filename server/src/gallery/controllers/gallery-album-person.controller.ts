import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { ApiTag, Permission } from 'src/enum.js';
import {
  AlbumPersonParamDto,
  AlbumPersonResponseDto,
  CreateAlbumPersonDto,
  UpdateAlbumPersonDto,
} from 'src/gallery/dtos/album-person.dto.js';
import { AlbumPersonService } from 'src/gallery/services/album-person.service.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';
import { UUIDParamDto } from 'src/validation.js';

// Album people (album-people-plan-2026-12-16). Mounted before AlbumController (see src/gallery/index.ts);
// `albums/:id/people` is a new route on both methods, so it collides with no upstream album route.
// Reads need AlbumRead; writes need AlbumUpdate at the guard and album OWNERSHIP in the service —
// the list is managed by the album's owners, exactly like the rest of album management.
@ApiTags(ApiTag.Albums)
@Controller('albums')
export class GalleryAlbumPersonController {
  constructor(private service: AlbumPersonService) {}

  @Get(':id/people')
  @Authenticated({ permission: Permission.AlbumRead })
  @Endpoint({
    summary: 'List the people of an album',
    description:
      "The album's people list: the names a memory in this album can be tagged with, in the order they were added.",
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  getAlbumPeople(@Auth() auth: AuthDto, @Param() { id }: UUIDParamDto): Promise<AlbumPersonResponseDto[]> {
    return this.service.list(auth, id);
  }

  @Post(':id/people')
  @Authenticated({ permission: Permission.AlbumUpdate })
  @Endpoint({
    summary: 'Add a person to an album',
    description:
      "Adds a name to the album's people list. Album owners only. Names are unique within the album, case-insensitively.",
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  createAlbumPerson(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDParamDto,
    @Body() dto: CreateAlbumPersonDto,
  ): Promise<AlbumPersonResponseDto> {
    return this.service.create(auth, id, dto);
  }

  @Patch(':id/people/:personId')
  @Authenticated({ permission: Permission.AlbumUpdate })
  @Endpoint({
    summary: 'Rename a person of an album',
    description: "Renames a name on the album's people list. Album owners only.",
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  updateAlbumPerson(
    @Auth() auth: AuthDto,
    @Param() { id, personId }: AlbumPersonParamDto,
    @Body() dto: UpdateAlbumPersonDto,
  ): Promise<AlbumPersonResponseDto> {
    return this.service.update(auth, id, personId, dto);
  }

  @Delete(':id/people/:personId')
  @Authenticated({ permission: Permission.AlbumUpdate })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Remove a person from an album',
    description:
      "Removes a name from the album's people list. Album owners only. Every memory tagged with this person loses the tag — this cannot be undone.",
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  async removeAlbumPerson(@Auth() auth: AuthDto, @Param() { id, personId }: AlbumPersonParamDto): Promise<void> {
    await this.service.remove(auth, id, personId);
  }
}
