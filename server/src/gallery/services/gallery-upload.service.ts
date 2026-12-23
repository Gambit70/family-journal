import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { appendFile, mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import sanitize from 'sanitize-filename';
import { StorageCore } from 'src/cores/storage.core.js';
import { AssetMediaResponseDto, AssetMediaStatus } from 'src/dtos/asset-media-response.dto.js';
import { AssetMediaCreateDto } from 'src/dtos/asset-media.dto.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { AssetVisibility, CacheControl, ImmichHeader, Permission, StorageFolder } from 'src/enum.js';
import {
  StartUploadDto,
  UploadChunkResponseDto,
  UploadSessionCreatedDto,
  UploadSessionStatusDto,
  UploadSessionSummaryDto,
} from 'src/gallery/dtos/upload-session.dto.js';
import { getUploadError } from 'src/gallery/utils/upload-guard.js';
import { BaseService } from 'src/services/base.service.js';
import type { UploadFile } from 'src/types.js';
import { ImmichFileResponse, getFilenameExtension } from 'src/utils/file.js';
import { mimeTypes } from 'src/utils/mime-types.js';

/**
Chunked upload (2026-12-22 — `chunked-upload-design-2026-12-22.md`, owner decision: our own, Option A).

A file larger than the single-request threshold is sent as 8 MiB pieces to a server-side session. The record
and the bytes so far live on disk beside the ordinary upload folder:

    <media>/upload-sessions/<userId>/<sessionId>.json       the record
    <media>/upload-sessions/<userId>/<sessionId>.part       the bytes so far
    <media>/upload-sessions/<userId>/<sessionId>.thumb.jpg  the small preview shown in the paused reminder

Not inside `upload/`: that folder is walked by the integrity untracked-files scan and counted in per-user storage
usage, so part-files there would show up as untracked files and occupy quota. Sessions expire after 7 days.

**The finish is today's upload.** `completeUpload` hands a finished file (at the ordinary upload path) and the
original request fields to `AssetMediaService.uploadAsset`, so duplicate detection, quota, metadata, thumbnails,
transcode and the S3 write backend behave exactly as for a single-request upload.
*/

/** Piece size the server asks for; 8 MiB is far below Cloudflare's 100 MB request ceiling. */
export const UPLOAD_CHUNK_SIZE = 8 * 1024 * 1024;
/** The runaway backstop above a legitimate two-minute 4K clip (~375 MB). */
export const UPLOAD_MAX_SIZE = 500 * 1024 * 1024;
const CHUNK_SLACK = 64 * 1024;
const PREVIEW_MAX_BYTES = 100 * 1024;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_FOLDER = 'upload-sessions';

type UploadMetadataItem = { key: string; value: Record<string, unknown> };

interface UploadSessionRecord {
  sessionId: string;
  userId: string;
  /** The upload uuid, which becomes the asset's temp file name (as in FileUploadInterceptor). */
  uuid: string;
  filename: string;
  extension: string;
  size: number;
  checksum: string;
  fileCreatedAt: string;
  fileModifiedAt: string;
  duration?: number;
  albumId?: string;
  isFavorite?: boolean;
  visibility?: AssetVisibility;
  metadata?: UploadMetadataItem[];
  receivedBytes: number;
  chunkSize: number;
  hasPreview: boolean;
  createdAt: string;
  updatedAt: string;
  /** Set once `uploadAsset` answered, so a retried complete returns the same answer. */
  completed?: { id: string; status: AssetMediaStatus };
}

export type CompleteUpload = (dto: AssetMediaCreateDto, file: UploadFile) => Promise<AssetMediaResponseDto>;

@Injectable()
export class GalleryUploadService extends BaseService {
  private readonly locks = new Map<string, Promise<unknown>>();

  async startUpload(auth: AuthDto, dto: StartUploadDto): Promise<UploadSessionCreatedDto> {
    await this.requireAccess({ auth, permission: Permission.AssetUpload, ids: [auth.user.id] });

    if (!mimeTypes.isAsset(dto.filename)) {
      throw new BadRequestException(`Unsupported file type ${dto.filename}`);
    }
    if (dto.size > UPLOAD_MAX_SIZE) {
      throw new PayloadTooLargeException('File is too large');
    }
    this.requireQuota(auth, dto.size);

    const userId = auth.user.id;
    const checksum = dto.checksum.toLowerCase();
    await this.purgeExpired(userId);

    const unfinished = (await this.readSessions(userId)).filter((session) => !session.completed);
    // The phone's picker re-muxes a clip on every pick: the bytes match except a few header timestamps, so the
    // sha1 changes each time (2026-12-23 — 45 bytes in the first 114 KB of a 225 MB clip). So a session also
    // matches the same clip by name, size and file date; the furthest-along one wins and the others are
    // dropped. The bytes a session already holds stay in front of the file, so the digest at completeUpload
    // still matches that session's checksum.
    const candidates = unfinished.filter((session) => session.checksum === checksum || this.isSameClip(session, dto));
    const existing = candidates.sort((a, b) => b.receivedBytes - a.receivedBytes)[0];
    if (existing) {
      for (const other of candidates) {
        if (other.sessionId !== existing.sessionId) {
          await this.deleteSession(other);
          this.logger.log(
            `Dropping upload ${other.sessionId} (${other.receivedBytes} of ${other.size} bytes) — superseded by ${existing.sessionId}`,
          );
        }
      }
      // one line per resumed upload — enough to see a resume in the log, nothing per piece
      const rehashed = existing.checksum === checksum ? '' : ' (same clip, re-hashed by the phone)';
      this.logger.log(
        `Resuming upload ${existing.sessionId} at ${existing.receivedBytes} of ${existing.size} bytes${rehashed}`,
      );
      return this.toCreated(existing);
    }

    const now = new Date().toISOString();
    const sessionId = randomUUID();
    const record: UploadSessionRecord = {
      sessionId,
      userId,
      uuid: randomUUID(),
      filename: dto.filename,
      extension: getFilenameExtension(dto.filename),
      size: dto.size,
      checksum,
      fileCreatedAt: dto.fileCreatedAt.toISOString(),
      fileModifiedAt: dto.fileModifiedAt.toISOString(),
      duration: dto.duration,
      albumId: dto.albumId,
      isFavorite: dto.isFavorite,
      visibility: dto.visibility,
      metadata: dto.metadata as UploadMetadataItem[] | undefined,
      receivedBytes: 0,
      chunkSize: UPLOAD_CHUNK_SIZE,
      hasPreview: await this.writePreview(userId, sessionId, dto.thumbnail),
      createdAt: now,
      updatedAt: now,
    };

    await this.writeRecord(record);
    return this.toCreated(record);
  }

  async getUploadStatus(auth: AuthDto, sessionId: string): Promise<UploadSessionStatusDto> {
    await this.requireAccess({ auth, permission: Permission.AssetUpload, ids: [auth.user.id] });
    const session = await this.requireSession(auth.user.id, sessionId);
    return { receivedBytes: session.receivedBytes, size: session.size };
  }

  async listUploads(auth: AuthDto): Promise<UploadSessionSummaryDto[]> {
    await this.requireAccess({ auth, permission: Permission.AssetUpload, ids: [auth.user.id] });
    await this.purgeExpired(auth.user.id);

    const sessions = (await this.readSessions(auth.user.id)).filter((session) => !session.completed);
    // one reminder row per clip: a re-hash leaves a second session for the same clip (see startUpload) — show
    // the one that is furthest along
    const furthest = new Map<string, UploadSessionRecord>();
    for (const session of sessions) {
      const clip = `${session.filename}|${session.size}|${session.fileCreatedAt}`;
      const kept = furthest.get(clip);
      if (!kept || session.receivedBytes > kept.receivedBytes) {
        furthest.set(clip, session);
      }
    }
    const listed = [...furthest.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const summaries: UploadSessionSummaryDto[] = [];
    for (const session of listed) {
      summaries.push({
        sessionId: session.sessionId,
        filename: session.filename,
        size: session.size,
        receivedBytes: session.receivedBytes,
        albumId: session.albumId ?? null,
        albumName: await this.albumName(session.albumId),
        createdAt: session.createdAt,
        hasPreview: session.hasPreview,
      });
    }

    return summaries;
  }

  async appendChunk(
    auth: AuthDto,
    sessionId: string,
    offset: number,
    stream: Readable,
    contentLength?: number,
  ): Promise<UploadChunkResponseDto> {
    await this.requireAccess({ auth, permission: Permission.AssetUpload, ids: [auth.user.id] });

    return this.withSessionLock(sessionId, async () => {
      const session = await this.requireSession(auth.user.id, sessionId);

      if (offset < session.receivedBytes) {
        // a retry after a lost reply: nothing to write, the server's number wins
        stream.resume();
        return { receivedBytes: session.receivedBytes };
      }
      if (session.receivedBytes >= session.size) {
        stream.resume();
        throw new ConflictException({ message: 'Upload is already complete', receivedBytes: session.receivedBytes });
      }
      if (offset > session.receivedBytes) {
        stream.resume();
        throw new ConflictException({
          message: 'Offset does not match the bytes received',
          receivedBytes: session.receivedBytes,
        });
      }

      const limit = session.chunkSize + CHUNK_SLACK;
      if (contentLength !== undefined && contentLength > limit) {
        stream.resume();
        throw new PayloadTooLargeException('Upload piece is too large');
      }
      if (contentLength !== undefined && offset + contentLength > session.size) {
        stream.resume();
        throw new BadRequestException('Upload piece extends past the end of the file');
      }

      const buffer = await this.readPiece(stream, limit);
      if (buffer.length === 0) {
        throw new BadRequestException('Upload piece is empty');
      }
      if (offset + buffer.length > session.size) {
        throw new BadRequestException('Upload piece extends past the end of the file');
      }

      await appendFile(this.partPath(session.userId, sessionId), buffer);
      session.receivedBytes = offset + buffer.length;
      session.updatedAt = new Date().toISOString();
      await this.writeRecord(session);
      return { receivedBytes: session.receivedBytes };
    });
  }

  /**
  Finish an upload. `upload` is the caller's bridge to `AssetMediaService.uploadAsset` — services here extend
  BaseService with the repository constructor signature, so the controller passes the call in. Returns CREATED
  or DUPLICATE; a retried complete returns the same answer.
  */
  async completeUpload(auth: AuthDto, sessionId: string, upload: CompleteUpload): Promise<AssetMediaResponseDto> {
    await this.requireAccess({ auth, permission: Permission.AssetUpload, ids: [auth.user.id] });

    return this.withSessionLock(sessionId, async () => {
      const session = await this.requireSession(auth.user.id, sessionId);
      if (session.completed) {
        return session.completed;
      }
      if (session.receivedBytes !== session.size) {
        throw new BadRequestException({ message: 'Upload is incomplete', receivedBytes: session.receivedBytes });
      }

      const partPath = this.partPath(session.userId, sessionId);
      const digest = await this.hashFile(partPath);
      const head = await this.readHead(partPath);
      const uploadError = getUploadError(head, digest, { [ImmichHeader.Checksum]: session.checksum });
      if (uploadError) {
        await this.deleteSession(session);
        throw new BadRequestException(uploadError);
      }

      const folder = StorageCore.getNestedFolder(StorageFolder.Upload, session.userId, session.uuid);
      const originalPath = join(folder, sanitize(`${session.uuid}${session.extension}`));
      await mkdir(folder, { recursive: true });
      await rename(partPath, originalPath);

      const dto = {
        fileCreatedAt: new Date(session.fileCreatedAt),
        fileModifiedAt: new Date(session.fileModifiedAt),
        filename: session.filename,
        isFavorite: session.isFavorite,
        visibility: session.visibility,
        duration: session.duration,
        metadata: session.metadata,
      } as AssetMediaCreateDto;
      const file: UploadFile = {
        uuid: session.uuid,
        checksum: digest,
        originalPath,
        originalName: session.filename,
        size: session.size,
      };

      let response: AssetMediaResponseDto;
      try {
        response = await upload(dto, file);
      } catch (error) {
        // the upload path cleans up the renamed file itself; the session cannot continue without its bytes
        await this.deleteSession(session);
        throw error;
      }

      session.completed = { id: response.id, status: response.status };
      session.receivedBytes = session.size;
      session.hasPreview = false;
      session.updatedAt = new Date().toISOString();
      await this.writeRecord(session);
      await rm(this.previewPath(session.userId, sessionId), { force: true });
      return response;
    });
  }

  /** Cancel (or dismiss) an upload: the record, the bytes so far and the preview are removed. */
  async cancelUpload(auth: AuthDto, sessionId: string): Promise<void> {
    await this.requireAccess({ auth, permission: Permission.AssetUpload, ids: [auth.user.id] });
    await this.withSessionLock(sessionId, async () => {
      const session = await this.requireSession(auth.user.id, sessionId);
      await this.deleteSession(session);
    });
  }

  async getPreview(auth: AuthDto, sessionId: string): Promise<ImmichFileResponse> {
    await this.requireAccess({ auth, permission: Permission.AssetUpload, ids: [auth.user.id] });
    const session = await this.requireSession(auth.user.id, sessionId);
    if (!session.hasPreview) {
      throw new NotFoundException('No preview for this upload');
    }
    return new ImmichFileResponse({
      path: this.previewPath(session.userId, sessionId),
      contentType: 'image/jpeg',
      cacheControl: CacheControl.PrivateWithCache,
      fileName: 'preview.jpg',
    });
  }

  private toCreated(session: UploadSessionRecord): UploadSessionCreatedDto {
    return {
      sessionId: session.sessionId,
      chunkSize: session.chunkSize,
      receivedBytes: session.receivedBytes,
      size: session.size,
    };
  }

  /** Same clip from the phone's picker — same name, size and file date — whatever its header timestamps say. */
  private isSameClip(session: UploadSessionRecord, dto: StartUploadDto): boolean {
    return (
      session.filename === dto.filename &&
      session.size === dto.size &&
      session.fileCreatedAt === dto.fileCreatedAt.toISOString()
    );
  }

  /** One writer per session at a time: a retried piece and its reply must not race one another. */
  private async withSessionLock<T>(sessionId: string, run: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(sessionId) ?? Promise.resolve();
    const next = previous.then(run, run);
    const guard = next.then(
      () => undefined,
      () => undefined,
    );
    this.locks.set(sessionId, guard);
    try {
      return await next;
    } finally {
      if (this.locks.get(sessionId) === guard) {
        this.locks.delete(sessionId);
      }
    }
  }

  private userDir(userId: string): string {
    return join(StorageCore.getMediaLocation(), SESSION_FOLDER, userId);
  }

  private recordPath(userId: string, sessionId: string): string {
    return join(this.userDir(userId), `${sessionId}.json`);
  }

  private partPath(userId: string, sessionId: string): string {
    return join(this.userDir(userId), `${sessionId}.part`);
  }

  private previewPath(userId: string, sessionId: string): string {
    return join(this.userDir(userId), `${sessionId}.thumb.jpg`);
  }

  private async requireSession(userId: string, sessionId: string): Promise<UploadSessionRecord> {
    const session = await this.readSessionFile(this.recordPath(userId, sessionId));
    if (!session || session.userId !== userId || session.sessionId !== sessionId) {
      throw new NotFoundException('Upload not found');
    }
    return session;
  }

  private async readSessions(userId: string): Promise<UploadSessionRecord[]> {
    const dir = this.userDir(userId);
    const sessions: UploadSessionRecord[] = [];
    for (const name of await this.readDir(dir)) {
      if (!name.endsWith('.json')) {
        continue;
      }
      const session = await this.readSessionFile(join(dir, name));
      if (session) {
        sessions.push(session);
      }
    }
    return sessions;
  }

  private async readSessionFile(path: string): Promise<UploadSessionRecord | undefined> {
    try {
      return JSON.parse(await readFile(path, 'utf8')) as UploadSessionRecord;
    } catch {
      return undefined;
    }
  }

  /** Written to a temp name and renamed, so a crash mid-write leaves the previous record intact. */
  private async writeRecord(session: UploadSessionRecord): Promise<void> {
    await mkdir(this.userDir(session.userId), { recursive: true });
    const path = this.recordPath(session.userId, session.sessionId);
    const tmp = `${path}.tmp`;
    await writeFile(tmp, JSON.stringify(session));
    await rename(tmp, path);
  }

  /** The preview is best-effort: a small image data URL only; anything else is simply not stored. */
  private async writePreview(userId: string, sessionId: string, thumbnail?: string): Promise<boolean> {
    if (!thumbnail) {
      return false;
    }
    const match = /^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(thumbnail);
    if (!match) {
      return false;
    }
    const bytes = Buffer.from(match[1], 'base64');
    if (bytes.length === 0 || bytes.length > PREVIEW_MAX_BYTES) {
      return false;
    }
    await mkdir(this.userDir(userId), { recursive: true });
    await writeFile(this.previewPath(userId, sessionId), bytes);
    return true;
  }

  private async deleteSession(session: UploadSessionRecord): Promise<void> {
    await rm(this.recordPath(session.userId, session.sessionId), { force: true });
    await rm(this.partPath(session.userId, session.sessionId), { force: true });
    await rm(this.previewPath(session.userId, session.sessionId), { force: true });
  }

  /** Sessions older than 7 days go when a new upload starts or the list is read; so do stray files. */
  private async purgeExpired(userId: string): Promise<void> {
    const dir = this.userDir(userId);
    const sessions = await this.readSessions(userId);
    const live = new Set<string>();
    for (const session of sessions) {
      if (Date.now() - new Date(session.createdAt).getTime() > SESSION_TTL_MS) {
        await this.deleteSession(session);
      } else {
        live.add(session.sessionId);
      }
    }
    for (const name of await this.readDir(dir)) {
      const sessionId = name.replace(/\.(json|part|thumb\.jpg)$/u, '');
      if (live.has(sessionId)) {
        continue;
      }
      const path = join(dir, name);
      try {
        const info = await stat(path);
        if (Date.now() - info.mtimeMs > SESSION_TTL_MS) {
          await rm(path, { force: true });
        }
      } catch {
        // already gone
      }
    }
  }

  private async readDir(dir: string): Promise<string[]> {
    try {
      return await readdir(dir);
    } catch {
      return [];
    }
  }

  private async readPiece(stream: Readable, limit: number): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of stream) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      total += buffer.length;
      if (total > limit) {
        throw new PayloadTooLargeException('Upload piece is too large');
      }
      chunks.push(buffer);
    }
    return Buffer.concat(chunks, total);
  }

  private async hashFile(path: string): Promise<Buffer> {
    const hash = createHash('sha1');
    for await (const chunk of createReadStream(path)) {
      hash.update(chunk as Buffer);
    }
    return hash.digest();
  }

  private async readHead(path: string): Promise<Buffer> {
    const handle = await open(path, 'r');
    try {
      // enough for the Exiv2 magic (6 bytes) the upload guard checks
      const buffer = Buffer.alloc(16);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  private async albumName(albumId: string | undefined): Promise<string | null> {
    if (!albumId) {
      return null;
    }
    try {
      const album = await this.albumRepository.getById(albumId);
      return album?.albumName ?? null;
    } catch {
      return null;
    }
  }

  private requireQuota(auth: AuthDto, size: number) {
    if (auth.user.quotaSizeInBytes !== null && auth.user.quotaSizeInBytes < auth.user.quotaUsageInBytes + size) {
      throw new BadRequestException('Quota has been exceeded!');
    }
  }
}
