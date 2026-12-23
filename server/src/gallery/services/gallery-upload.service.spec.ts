import { BadRequestException, ConflictException, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { StorageCore } from 'src/cores/storage.core.js';
import { AssetMediaStatus } from 'src/dtos/asset-media-response.dto.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { AssetVisibility } from 'src/enum.js';
import type { StartUploadDto } from 'src/gallery/dtos/upload-session.dto.js';
import {
  CompleteUpload,
  GalleryUploadService,
  UPLOAD_CHUNK_SIZE,
  UPLOAD_MAX_SIZE,
} from 'src/gallery/services/gallery-upload.service.js';
import { authStub } from 'test/fixtures/auth.stub.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

// Chunked upload (2026-12-22) — sessions are files under <media>/upload-sessions/<userId>/, so these tests run
// against a real temp media location instead of mocking fs.
const sha1 = (data: string | Buffer) => createHash('sha1').update(data).digest('hex');
const body = (bytes: Buffer | string) => Readable.from([Buffer.from(bytes)]) as unknown as Readable;
const creation = new Date('2026-12-20T10:00:00.000Z');
const modification = new Date('2026-12-20T10:05:00.000Z');

const startDto = (overrides: Partial<StartUploadDto> = {}): StartUploadDto =>
  ({
    filename: 'VID_0001.mp4',
    size: 5,
    checksum: sha1('hello'),
    fileCreatedAt: creation,
    fileModifiedAt: modification,
    ...overrides,
  }) as StartUploadDto;

const tinyPreview = () =>
  `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]).toString('base64')}`;

describe(GalleryUploadService.name, () => {
  let sut: GalleryUploadService;
  let mocks: ServiceMocks;
  let media: string;

  beforeEach(async () => {
    // newTestService() builds the storage-repository mock, which resets StorageCore to /data — so the temp
    // media location is set after it, never before.
    ({ sut, mocks } = newTestService(GalleryUploadService));
    media = await mkdtemp(join(tmpdir(), 'gallery-upload-'));
    StorageCore.setMediaLocation(media);
    mocks.album.getById.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    StorageCore.setMediaLocation(undefined as unknown as string);
    await rm(media, { recursive: true, force: true });
  });

  const userDir = (auth: AuthDto = authStub.admin) => join(media, 'upload-sessions', auth.user.id);

  describe('startUpload', () => {
    it('creates a session for a new file', async () => {
      const created = await sut.startUpload(authStub.admin, startDto());

      expect(created).toEqual({
        sessionId: expect.any(String),
        chunkSize: UPLOAD_CHUNK_SIZE,
        receivedBytes: 0,
        size: 5,
      });
      const record = JSON.parse(await readFile(join(userDir(), `${created.sessionId}.json`), 'utf8'));
      expect(record).toMatchObject({
        sessionId: created.sessionId,
        userId: authStub.admin.user.id,
        filename: 'VID_0001.mp4',
        extension: '.mp4',
        size: 5,
        checksum: sha1('hello'),
        receivedBytes: 0,
      });
    });

    it('returns the existing session for the same checksum, with the bytes it already has', async () => {
      const first = await sut.startUpload(authStub.admin, startDto());
      await sut.appendChunk(authStub.admin, first.sessionId, 0, body('hel'));

      const again = await sut.startUpload(authStub.admin, startDto());
      expect(again.sessionId).toBe(first.sessionId);
      expect(again.receivedBytes).toBe(3);
      expect(mocks.logger.log).toHaveBeenCalledWith(`Resuming upload ${first.sessionId} at 3 of 5 bytes`);
    });

    it('resumes the same clip when the phone re-hashes it (header timestamps differ)', async () => {
      const first = await sut.startUpload(authStub.admin, startDto());
      await sut.appendChunk(authStub.admin, first.sessionId, 0, body('hel'));

      const again = await sut.startUpload(authStub.admin, startDto({ checksum: sha1('hello, re-muxed') }));
      expect(again.sessionId).toBe(first.sessionId);
      expect(again.receivedBytes).toBe(3);
      expect(mocks.logger.log).toHaveBeenCalledWith(
        `Resuming upload ${first.sessionId} at 3 of 5 bytes (same clip, re-hashed by the phone)`,
      );
    });

    it('resumes the furthest-along copy of the clip and drops the other one', async () => {
      const older = await sut.startUpload(authStub.admin, startDto());
      await sut.appendChunk(authStub.admin, older.sessionId, 0, body('he'));
      // a second session for the same clip, left by a pick that hashed differently and got further
      const siblingId = 'aaaaaaaa-1111-4111-8111-111111111111';
      const record = JSON.parse(await readFile(join(userDir(), `${older.sessionId}.json`), 'utf8'));
      await writeFile(
        join(userDir(), `${siblingId}.json`),
        JSON.stringify({ ...record, sessionId: siblingId, checksum: sha1('re-muxed'), receivedBytes: 4 }),
      );

      const again = await sut.startUpload(authStub.admin, startDto({ checksum: sha1('re-muxed') }));
      expect(again.sessionId).toBe(siblingId);
      expect(again.receivedBytes).toBe(4);
      expect(mocks.logger.log).toHaveBeenCalledWith(`Resuming upload ${siblingId} at 4 of 5 bytes`);
      expect(mocks.logger.log).toHaveBeenCalledWith(
        `Dropping upload ${older.sessionId} (2 of 5 bytes) — superseded by ${siblingId}`,
      );
      await expect(readFile(join(userDir(), `${older.sessionId}.json`), 'utf8')).rejects.toThrow();
    });

    it('does not resume another user’s session', async () => {
      const mine = await sut.startUpload(authStub.admin, startDto());
      const theirs = await sut.startUpload(authStub.user1, startDto());
      expect(theirs.sessionId).not.toBe(mine.sessionId);
    });

    it('refuses a file over the 500 MB backstop', async () => {
      await expect(sut.startUpload(authStub.admin, startDto({ size: UPLOAD_MAX_SIZE + 1 }))).rejects.toBeInstanceOf(
        PayloadTooLargeException,
      );
    });

    it('refuses an unsupported file type', async () => {
      await expect(sut.startUpload(authStub.admin, startDto({ filename: 'notes.txt' }))).rejects.toThrow(
        'Unsupported file type notes.txt',
      );
    });

    it('refuses when the account quota would be exceeded', async () => {
      const auth: AuthDto = {
        ...authStub.admin,
        user: { ...authStub.admin.user, quotaSizeInBytes: 42, quotaUsageInBytes: 40 },
      };
      await expect(sut.startUpload(auth, startDto())).rejects.toThrow('Quota has been exceeded!');
    });

    it('stores a small preview and records that it exists', async () => {
      const created = await sut.startUpload(authStub.admin, startDto({ thumbnail: tinyPreview() }));
      const files = await readdir(userDir());
      expect(files).toContain(`${created.sessionId}.thumb.jpg`);
      await expect(sut.getPreview(authStub.admin, created.sessionId)).resolves.toMatchObject({
        contentType: 'image/jpeg',
      });
    });

    it('ignores a malformed or oversized preview without failing the upload', async () => {
      const huge = `data:image/jpeg;base64,${Buffer.alloc(200 * 1024, 1).toString('base64')}`;
      const malformed = await sut.startUpload(authStub.admin, startDto({ thumbnail: 'not an image' }));
      const oversized = await sut.startUpload(
        authStub.admin,
        startDto({ checksum: sha1('other'), filename: 'IMG_0002.jpg', thumbnail: huge }),
      );

      expect((await sut.listUploads(authStub.admin)).map((u) => u.hasPreview)).toEqual([false, false]);
      await expect(sut.getPreview(authStub.admin, malformed.sessionId)).rejects.toBeInstanceOf(NotFoundException);
      await expect(sut.getPreview(authStub.admin, oversized.sessionId)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('appendChunk', () => {
    it('appends pieces in order and returns the new byte count', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());

      await expect(sut.appendChunk(authStub.admin, sessionId, 0, body('he'))).resolves.toEqual({ receivedBytes: 2 });
      await expect(sut.appendChunk(authStub.admin, sessionId, 2, body('llo'))).resolves.toEqual({ receivedBytes: 5 });

      expect(await readFile(join(userDir(), `${sessionId}.part`), 'utf8')).toBe('hello');
      await expect(sut.getUploadStatus(authStub.admin, sessionId)).resolves.toEqual({ receivedBytes: 5, size: 5 });
    });

    it('acknowledges a piece that is behind the server without writing it again', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());
      await sut.appendChunk(authStub.admin, sessionId, 0, body('he'));

      await expect(sut.appendChunk(authStub.admin, sessionId, 0, body('XX'))).resolves.toEqual({ receivedBytes: 2 });
      expect(await readFile(join(userDir(), `${sessionId}.part`), 'utf8')).toBe('he');
    });

    it('refuses a piece ahead of the server with 409 and the count it has', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());
      await sut.appendChunk(authStub.admin, sessionId, 0, body('he'));

      const error = await sut.appendChunk(authStub.admin, sessionId, 4, body('llo')).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({ receivedBytes: 2 });
    });

    it('refuses a piece past the end of the file', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto({ size: 4 }));

      await expect(sut.appendChunk(authStub.admin, sessionId, 0, body('hello!'))).rejects.toThrow(
        'Upload piece extends past the end of the file',
      );
      await expect(sut.getUploadStatus(authStub.admin, sessionId)).resolves.toEqual({ receivedBytes: 0, size: 4 });
    });

    it('refuses an empty piece', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());
      await expect(sut.appendChunk(authStub.admin, sessionId, 0, body(Buffer.alloc(0)))).rejects.toThrow(
        'Upload piece is empty',
      );
    });

    it('refuses a piece larger than the piece size the server asked for', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());
      const recordPath = join(userDir(), `${sessionId}.json`);
      const record = JSON.parse(await readFile(recordPath, 'utf8'));
      record.chunkSize = 4;
      await writeFile(recordPath, JSON.stringify(record));
      const big = Buffer.alloc(70 * 1024, 1);

      // refused on Content-Length before the body is read
      await expect(sut.appendChunk(authStub.admin, sessionId, 0, body(big), big.length)).rejects.toBeInstanceOf(
        PayloadTooLargeException,
      );
      // and while reading when there is no Content-Length
      await expect(sut.appendChunk(authStub.admin, sessionId, 0, body(big))).rejects.toBeInstanceOf(
        PayloadTooLargeException,
      );
      await expect(sut.getUploadStatus(authStub.admin, sessionId)).resolves.toEqual({ receivedBytes: 0, size: 5 });
    });

    it('refuses further pieces once the file is complete', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());
      await sut.appendChunk(authStub.admin, sessionId, 0, body('hello'));
      await expect(sut.appendChunk(authStub.admin, sessionId, 5, body('x'))).rejects.toBeInstanceOf(ConflictException);
    });

    it('treats another user’s session as not found', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());
      await expect(sut.appendChunk(authStub.user1, sessionId, 0, body('he'))).rejects.toBeInstanceOf(NotFoundException);
      await expect(sut.getUploadStatus(authStub.user1, sessionId)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('listUploads', () => {
    it('lists the caller’s unfinished uploads with album, progress and preview flag', async () => {
      mocks.album.getById.mockResolvedValue({ albumName: 'Naomi & Gemma' } as never);
      const albumId = 'de861c80-186e-4af7-b4f8-1f1e26d1ec39';
      const withAlbum = await sut.startUpload(authStub.admin, startDto({ albumId, thumbnail: tinyPreview() }));
      await sut.appendChunk(authStub.admin, withAlbum.sessionId, 0, body('he'));
      await sut.startUpload(authStub.admin, startDto({ checksum: sha1('other'), filename: 'IMG_0002.jpg' }));
      await sut.startUpload(authStub.user1, startDto({ checksum: sha1('theirs') }));

      const list = await sut.listUploads(authStub.admin);
      expect(list).toHaveLength(2);
      expect(list.find((u) => u.sessionId === withAlbum.sessionId)).toMatchObject({
        filename: 'VID_0001.mp4',
        size: 5,
        receivedBytes: 2,
        albumId,
        albumName: 'Naomi & Gemma',
        hasPreview: true,
      });
      expect(list.some((u) => u.filename === 'IMG_0002.jpg')).toBe(true);
      expect(mocks.album.getById).toHaveBeenCalledWith(albumId);
    });

    it('shows one reminder row per clip, the one furthest along', async () => {
      const older = await sut.startUpload(authStub.admin, startDto());
      await sut.appendChunk(authStub.admin, older.sessionId, 0, body('he'));
      const siblingId = 'bbbbbbbb-2222-4222-8222-222222222222';
      const record = JSON.parse(await readFile(join(userDir(), `${older.sessionId}.json`), 'utf8'));
      await writeFile(
        join(userDir(), `${siblingId}.json`),
        JSON.stringify({ ...record, sessionId: siblingId, checksum: sha1('re-muxed'), receivedBytes: 4 }),
      );

      const list = await sut.listUploads(authStub.admin);
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ sessionId: siblingId, receivedBytes: 4 });
    });

    it('does not list a finished upload', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());
      await sut.appendChunk(authStub.admin, sessionId, 0, body('hello'));
      await sut.completeUpload(authStub.admin, sessionId, async () => ({
        id: 'asset-1',
        status: AssetMediaStatus.CREATED,
      }));

      await expect(sut.listUploads(authStub.admin)).resolves.toEqual([]);
    });
  });

  describe('completeUpload', () => {
    it('refuses an upload whose bytes are not all there, with the count it has', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());
      await sut.appendChunk(authStub.admin, sessionId, 0, body('he'));

      const error = await sut
        .completeUpload(authStub.admin, sessionId, async () => ({}) as never)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toMatchObject({ receivedBytes: 2 });
    });

    it('refuses a checksum mismatch and discards the session', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());
      await sut.appendChunk(authStub.admin, sessionId, 0, body('HELLO'));

      await expect(sut.completeUpload(authStub.admin, sessionId, async () => ({}) as never)).rejects.toThrow(
        'Checksum mismatch',
      );
      await expect(sut.getUploadStatus(authStub.admin, sessionId)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('refuses an Exiv2 metadata blob', async () => {
      const blob = Buffer.from([0xff, 0x01, 0x45, 0x78, 0x69, 0x76, 0x00, 0x01]);
      const { sessionId } = await sut.startUpload(
        authStub.admin,
        startDto({ size: blob.length, checksum: sha1(blob) }),
      );
      await sut.appendChunk(authStub.admin, sessionId, 0, body(blob));

      await expect(sut.completeUpload(authStub.admin, sessionId, async () => ({}) as never)).rejects.toThrow(
        'File is an Exiv2 metadata blob',
      );
      await expect(sut.getUploadStatus(authStub.admin, sessionId)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('finishes through the upload callback with the fields from the start call, and repeats the answer', async () => {
      const albumId = 'de861c80-186e-4af7-b4f8-1f1e26d1ec39';
      const { sessionId } = await sut.startUpload(
        authStub.admin,
        startDto({
          filename: 'IMG_0001.JPG',
          visibility: AssetVisibility.Timeline,
          isFavorite: true,
          albumId,
          thumbnail: tinyPreview(),
        }),
      );
      await sut.appendChunk(authStub.admin, sessionId, 0, body('hello'));

      const calls: Array<{ dto: Record<string, unknown>; file: Awaited<Parameters<CompleteUpload>[1]> }> = [];
      const upload: CompleteUpload = async (dto, file) => {
        calls.push({ dto: dto as never, file });
        return { id: 'asset-1', status: AssetMediaStatus.CREATED };
      };

      await expect(sut.completeUpload(authStub.admin, sessionId, upload)).resolves.toEqual({
        id: 'asset-1',
        status: AssetMediaStatus.CREATED,
      });
      expect(calls).toHaveLength(1);
      expect(calls[0].dto).toMatchObject({
        fileCreatedAt: creation,
        fileModifiedAt: modification,
        filename: 'IMG_0001.JPG',
        isFavorite: true,
        visibility: AssetVisibility.Timeline,
      });
      expect(calls[0].file).toMatchObject({
        size: 5,
        originalName: 'IMG_0001.JPG',
        checksum: Buffer.from(sha1('hello'), 'hex'),
      });
      // the finished file sits where a single-request upload would have left it
      expect(calls[0].file.originalPath.endsWith(`${calls[0].file.uuid}.JPG`)).toBe(true);
      expect(await readdir(userDir())).not.toContain(`${sessionId}.part`);
      expect(await readdir(userDir())).not.toContain(`${sessionId}.thumb.jpg`);

      // a retried complete returns the same answer without calling upload again
      await expect(sut.completeUpload(authStub.admin, sessionId, upload)).resolves.toEqual({
        id: 'asset-1',
        status: AssetMediaStatus.CREATED,
      });
      expect(calls).toHaveLength(1);
    });

    it('discards the session when the upload path fails', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());
      await sut.appendChunk(authStub.admin, sessionId, 0, body('hello'));

      await expect(
        sut.completeUpload(authStub.admin, sessionId, async () => {
          throw new Error('Database is down');
        }),
      ).rejects.toThrow('Database is down');
      await expect(sut.getUploadStatus(authStub.admin, sessionId)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('cancelUpload', () => {
    it('removes the record, the bytes and the preview', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto({ thumbnail: tinyPreview() }));
      await sut.appendChunk(authStub.admin, sessionId, 0, body('he'));

      await sut.cancelUpload(authStub.admin, sessionId);

      await expect(sut.getUploadStatus(authStub.admin, sessionId)).rejects.toBeInstanceOf(NotFoundException);
      await expect(sut.getPreview(authStub.admin, sessionId)).rejects.toBeInstanceOf(NotFoundException);
      await expect(readdir(userDir())).resolves.toEqual([]);
    });

    it('treats another user’s session as not found', async () => {
      const { sessionId } = await sut.startUpload(authStub.admin, startDto());
      await expect(sut.cancelUpload(authStub.user1, sessionId)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('expiry', () => {
    it('removes a session older than 7 days when a new upload starts', async () => {
      const old = await sut.startUpload(authStub.admin, startDto({ checksum: sha1('old') }));
      const recordPath = join(userDir(), `${old.sessionId}.json`);
      const record = JSON.parse(await readFile(recordPath, 'utf8'));
      record.createdAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
      await writeFile(recordPath, JSON.stringify(record));

      await sut.startUpload(authStub.admin, startDto({ checksum: sha1('new') }));

      await expect(sut.getUploadStatus(authStub.admin, old.sessionId)).rejects.toBeInstanceOf(NotFoundException);
      expect(await readdir(userDir())).not.toContain(`${old.sessionId}.json`);
    });
  });
});
