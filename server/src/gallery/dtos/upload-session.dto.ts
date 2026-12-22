import { createZodDto } from 'nestjs-zod';
import z from 'zod';
import { AssetMetadataUpsertItemSchema } from 'src/dtos/asset.dto.js';
import { AssetVisibilitySchema } from 'src/enum.js';
import { isoDatetimeToDate } from 'src/validation.js';

// Chunked upload (2026-12-22 — chunked-upload-design-2026-12-22.md): a file larger than the single-request
// threshold goes up in 8 MiB pieces through a server-side session, so a phone that locks, a dropped
// connection or a closed tab continues from the bytes the server already has instead of starting again.
// The session is keyed by (user, sha1 checksum), which is what makes picking the same file again resume.

/**
Start (or resume) an upload. The same user + the same checksum returns the unfinished session that already
exists instead of starting a second one.
*/
const StartUploadSchema = z
  .object({
    filename: z.string().min(1).max(255).describe('Original file name, with its extension'),
    size: z.number().int().positive().describe('Exact byte length of the file'),
    fileCreatedAt: isoDatetimeToDate.describe('File creation date'),
    fileModifiedAt: isoDatetimeToDate.describe('File modification date'),
    checksum: z
      .string()
      .regex(/^[0-9a-fA-F]{40}$/, 'Expected a hex SHA-1 checksum')
      .describe('SHA-1 of the whole file as 40 hex characters'),
    duration: z.coerce.number().int().min(0).optional().describe('Duration in milliseconds (for videos)'),
    albumId: z.uuid().optional().describe('Album the upload is for — named in the paused reminder'),
    thumbnail: z
      .string()
      .optional()
      .describe('Small JPEG preview as a data URL made when the file was picked, shown in the paused reminder'),
    isFavorite: z.boolean().optional().describe('Mark as favorite'),
    visibility: AssetVisibilitySchema.optional(),
    metadata: z.array(AssetMetadataUpsertItemSchema).optional().describe('Asset metadata items'),
  })
  .meta({ id: 'StartUploadDto' });

const UploadSessionCreatedSchema = z
  .object({
    sessionId: z.uuidv4().describe('Upload session ID'),
    chunkSize: z.number().int().describe('Piece size in bytes the server expects'),
    receivedBytes: z.number().int().describe('Bytes the server already has for this upload'),
    size: z.number().int().describe('Total byte length of the file'),
  })
  .meta({ id: 'UploadSessionCreatedDto' });

const UploadSessionStatusSchema = z
  .object({
    receivedBytes: z.number().int().describe('Bytes the server already has for this upload'),
    size: z.number().int().describe('Total byte length of the file'),
  })
  .meta({ id: 'UploadSessionStatusDto' });

const UploadChunkResponseSchema = z
  .object({
    receivedBytes: z.number().int().describe('Bytes the server has after this piece'),
  })
  .meta({ id: 'UploadChunkResponseDto' });

const UploadChunkQuerySchema = z
  .object({
    offset: z.coerce.number().int().min(0).describe('Byte offset of this piece within the file'),
  })
  .meta({ id: 'UploadChunkQueryDto' });

const UploadSessionSummarySchema = z
  .object({
    sessionId: z.uuidv4().describe('Upload session ID'),
    filename: z.string().describe('Original file name'),
    size: z.number().int().describe('Total byte length of the file'),
    receivedBytes: z.number().int().describe('Bytes the server already has'),
    albumId: z.uuid().nullable().describe('Album the upload is for, or null'),
    albumName: z.string().nullable().describe('Name of that album, or null'),
    createdAt: z.string().describe('When the upload was started (ISO 8601)'),
    hasPreview: z.boolean().describe('Whether a small preview image exists for the reminder'),
  })
  .meta({ id: 'UploadSessionSummaryDto' });

export class StartUploadDto extends createZodDto(StartUploadSchema) {}
export class UploadSessionCreatedDto extends createZodDto(UploadSessionCreatedSchema) {}
export class UploadSessionStatusDto extends createZodDto(UploadSessionStatusSchema) {}
export class UploadChunkResponseDto extends createZodDto(UploadChunkResponseSchema) {}
export class UploadChunkQueryDto extends createZodDto(UploadChunkQuerySchema) {}
export class UploadSessionSummaryDto extends createZodDto(UploadSessionSummarySchema) {}
