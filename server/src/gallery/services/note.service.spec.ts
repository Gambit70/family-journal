import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AssetMediaStatus } from 'src/dtos/asset-media-response.dto.js';
import { AssetType, AssetVisibility, ChecksumAlgorithm } from 'src/enum.js';
import { NoteService } from 'src/gallery/services/note.service.js';
import { ASSET_CHECKSUM_CONSTRAINT } from 'src/utils/database.js';
import { AuthFactory } from 'test/factories/auth.factory.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

const albumId = '00000000-0000-4000-8000-000000000001';
const noteId = '00000000-0000-4000-8000-000000000002';
const sha1 = (value: string) => createHash('sha1').update(value, 'utf8').digest();

describe(NoteService.name, () => {
  let sut: NoteService;
  let mocks: ServiceMocks;
  const auth = AuthFactory.create();

  const allowAlbum = (allowed: string[]) => {
    mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set(allowed));
    mocks.access.album.checkSharedAlbumAccess.mockResolvedValue(new Set());
  };

  beforeEach(() => {
    ({ sut, mocks } = newTestService(NoteService));
    allowAlbum([albumId]);
    mocks.asset.getUploadAssetIdByChecksum.mockResolvedValue(undefined);
    mocks.asset.create.mockImplementation((values) => Promise.resolve({ ...values, id: noteId }) as never);
    mocks.album.addAssetIds.mockResolvedValue();
  });

  it('creates a NOTE asset with no file, the body as the caption, and puts it in the album', async () => {
    const takenAt = new Date('2026-09-17T12:00:00.000Z');
    const text = 'Naomi is doing enrolment\n\nWe arrived early';

    const result = await sut.createNote(auth, albumId, { text, takenAt });

    expect(result).toEqual({ id: noteId, status: AssetMediaStatus.CREATED });
    expect(mocks.asset.create).toHaveBeenCalledWith({
      ownerId: auth.user.id,
      libraryId: null,
      type: AssetType.Note,
      originalPath: expect.stringMatching(/^note\//),
      originalFileName: 'note-2026-09-17.txt',
      checksum: sha1(`2026-09-17\n${text}`),
      checksumAlgorithm: ChecksumAlgorithm.sha1File,
      fileCreatedAt: takenAt,
      fileModifiedAt: takenAt,
      localDateTime: takenAt,
      visibility: AssetVisibility.Timeline,
    });
    expect(mocks.asset.upsertExif).toHaveBeenCalledWith({
      exif: { assetId: noteId, description: text, fileSizeInByte: Buffer.byteLength(text, 'utf8') },
      lockedPropertiesBehavior: 'override',
    });
    expect(mocks.album.addAssetIds).toHaveBeenCalledWith(albumId, [noteId]);
    // The album cover is not set from a note, and no file-driven job is queued for it.
    expect(mocks.album.update).not.toHaveBeenCalled();
    expect(mocks.job.queue).not.toHaveBeenCalled();
    expect(mocks.job.queueAll).not.toHaveBeenCalled();
  });

  it('defaults takenAt to now', async () => {
    await sut.createNote(auth, albumId, { text: 'today' });

    expect(mocks.asset.create).toHaveBeenCalledWith(
      expect.objectContaining({
        originalFileName: expect.stringMatching(/^note-\d{4}-\d{2}-\d{2}\.txt$/),
        fileCreatedAt: expect.any(Date),
      }),
    );
  });

  it('is idempotent: the same text on the same day is a duplicate', async () => {
    const takenAt = new Date('2026-09-17T12:00:00.000Z');
    mocks.asset.getUploadAssetIdByChecksum.mockResolvedValue(noteId);

    await expect(sut.createNote(auth, albumId, { text: 'same', takenAt })).resolves.toEqual({
      id: noteId,
      status: AssetMediaStatus.DUPLICATE,
    });
    expect(mocks.asset.getUploadAssetIdByChecksum).toHaveBeenCalledWith(auth.user.id, sha1('2026-09-17\nsame'));
    expect(mocks.asset.create).not.toHaveBeenCalled();
  });

  it('treats the same text on a different day as a different note', async () => {
    await sut.createNote(auth, albumId, { text: 'same', takenAt: new Date('2026-09-17T12:00:00.000Z') });
    await sut.createNote(auth, albumId, { text: 'same', takenAt: new Date('2026-09-18T12:00:00.000Z') });

    const checksums = mocks.asset.create.mock.calls.map(([values]) => (values.checksum as Buffer).toString('hex'));
    expect(checksums).toEqual([sha1('2026-09-17\nsame').toString('hex'), sha1('2026-09-18\nsame').toString('hex')]);
  });

  it('reports a unique-constraint race as a duplicate', async () => {
    mocks.asset.getUploadAssetIdByChecksum.mockResolvedValueOnce(undefined).mockResolvedValueOnce(noteId);
    mocks.asset.create.mockRejectedValueOnce({ constraint_name: ASSET_CHECKSUM_CONSTRAINT });

    await expect(sut.createNote(auth, albumId, { text: 'race' })).resolves.toEqual({
      id: noteId,
      status: AssetMediaStatus.DUPLICATE,
    });
    expect(mocks.album.addAssetIds).not.toHaveBeenCalled();
  });

  it('refuses to create a note in an album the caller cannot add to', async () => {
    allowAlbum([]);

    await expect(sut.createNote(auth, albumId, { text: 'nope' })).rejects.toBeInstanceOf(BadRequestException);
    expect(mocks.asset.create).not.toHaveBeenCalled();
  });
});
