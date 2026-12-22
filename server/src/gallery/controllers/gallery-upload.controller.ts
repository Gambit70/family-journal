import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Next,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import { AssetMediaResponseDto } from 'src/dtos/asset-media-response.dto.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { ApiTag, Permission } from 'src/enum.js';
import {
  StartUploadDto,
  UploadChunkQueryDto,
  UploadChunkResponseDto,
  UploadSessionCreatedDto,
  UploadSessionStatusDto,
  UploadSessionSummaryDto,
} from 'src/gallery/dtos/upload-session.dto.js';
import { GalleryUploadService } from 'src/gallery/services/gallery-upload.service.js';
import { Auth, Authenticated, FileResponse } from 'src/middleware/auth.guard.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { AssetMediaService } from 'src/services/asset-media.service.js';
import { sendFile } from 'src/utils/file.js';
import { UUIDParamDto } from 'src/validation.js';

// Chunked upload (2026-12-22 — `chunked-upload-design-2026-12-22.md`). A file larger than the
// single-request threshold goes up in 8 MiB pieces through a session; the finish calls the same
// `AssetMediaService.uploadAsset` as a single-request upload. Every route belongs to the user who
// started the session; anyone else (or a signed-out request) gets 404 / 401.
@ApiTags(ApiTag.Assets)
@Controller('uploads')
export class GalleryUploadController {
  constructor(
    private readonly logger: LoggingRepository,
    private readonly service: GalleryUploadService,
    private readonly assetMediaService: AssetMediaService,
  ) {}

  @Post()
  @Authenticated({ permission: Permission.AssetUpload })
  @Endpoint({
    summary: 'Start or resume a chunked upload',
    description:
      'Starts an upload session for a file larger than the single-request threshold, or returns the unfinished session that already exists for the same user and file checksum — picking the same file again resumes it. The response carries the piece size and how many bytes the server already has.',
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  startUpload(@Auth() auth: AuthDto, @Body() dto: StartUploadDto): Promise<UploadSessionCreatedDto> {
    return this.service.startUpload(auth, dto);
  }

  @Get()
  @Authenticated({ permission: Permission.AssetUpload })
  @Endpoint({
    summary: 'List unfinished uploads',
    description: "Lists the caller's unfinished chunked uploads — the paused reminder shown when the app next opens.",
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  listUploads(@Auth() auth: AuthDto): Promise<UploadSessionSummaryDto[]> {
    return this.service.listUploads(auth);
  }

  @Get(':id')
  @Authenticated({ permission: Permission.AssetUpload })
  @Endpoint({
    summary: 'How many bytes the server has for an upload',
    description: 'Returns the bytes received for a chunked upload session the caller started.',
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  getUploadStatus(@Auth() auth: AuthDto, @Param() { id }: UUIDParamDto): Promise<UploadSessionStatusDto> {
    return this.service.getUploadStatus(auth, id);
  }

  @Put(':id/data')
  @Authenticated({ permission: Permission.AssetUpload })
  @Endpoint({
    summary: 'Send one piece of a chunked upload',
    description:
      'Sends the raw bytes of one piece at the given offset. A piece whose offset is behind what the server has is acknowledged with the current count; an offset ahead of it is refused with 409 and that count, so the browser can resync. A piece that would pass the end of the file, or the piece size, is refused.',
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  sendUploadChunk(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDParamDto,
    @Query() dto: UploadChunkQueryDto,
    @Req() req: Request,
  ): Promise<UploadChunkResponseDto> {
    const header = req.headers['content-length'];
    const contentLength = header === undefined ? undefined : Number(header);
    return this.service.appendChunk(
      auth,
      id,
      dto.offset,
      req,
      contentLength === undefined || Number.isNaN(contentLength) ? undefined : contentLength,
    );
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @Authenticated({ permission: Permission.AssetUpload })
  @Endpoint({
    summary: 'Finish a chunked upload',
    description:
      'Verifies the assembled file against the checksum and creates the memory through the ordinary upload path (duplicate detection, quota, metadata extraction, thumbnails and transcode as usual). Answers created or duplicate, and a retried call returns the same answer.',
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  completeUpload(@Auth() auth: AuthDto, @Param() { id }: UUIDParamDto): Promise<AssetMediaResponseDto> {
    return this.service.completeUpload(auth, id, (dto, file) => this.assetMediaService.uploadAsset(auth, dto, file));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Authenticated({ permission: Permission.AssetUpload })
  @Endpoint({
    summary: 'Cancel a chunked upload',
    description: 'Discards a chunked upload session: the record, the bytes received so far and the preview.',
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  async cancelUpload(@Auth() auth: AuthDto, @Param() { id }: UUIDParamDto): Promise<void> {
    await this.service.cancelUpload(auth, id);
  }

  @Get(':id/preview')
  @FileResponse()
  @Authenticated({ permission: Permission.AssetUpload })
  @Endpoint({
    summary: 'Preview of an unfinished upload',
    description: 'The small preview image made when the file was picked, shown beside the paused upload.',
    history: new HistoryBuilder().added('v2').beta('v2'),
  })
  async getUploadPreview(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDParamDto,
    @Res() res: Response,
    @Next() next: NextFunction,
  ): Promise<void> {
    await sendFile(res, next, () => this.service.getPreview(auth, id), this.logger);
  }
}
