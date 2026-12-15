import request from 'supertest';
import { AssetMediaStatus } from 'src/dtos/asset-media-response.dto.js';
import { GalleryNoteController } from 'src/gallery/controllers/gallery-note.controller.js';
import { NoteService } from 'src/gallery/services/note.service.js';
import { ControllerContext, controllerSetup, mockBaseService } from 'test/utils.js';

describe(GalleryNoteController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(NoteService);
  const albumId = '00000000-0000-4000-8000-000000000001';
  const noteId = '00000000-0000-4000-8000-000000000002';

  beforeAll(async () => {
    ctx = await controllerSetup(GalleryNoteController, [{ provide: NoteService, useValue: service }]);
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    ctx.reset();
  });

  describe('POST /albums/:id/notes', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).post(`/albums/${albumId}/notes`).send({ text: 'hello' });
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('should reject an invalid album id', async () => {
      const { status } = await request(ctx.getHttpServer()).post('/albums/invalid/notes').send({ text: 'hello' });
      expect(status).toEqual(400);
      expect(service.createNote).not.toHaveBeenCalled();
    });

    it('should reject empty text', async () => {
      const { status } = await request(ctx.getHttpServer()).post(`/albums/${albumId}/notes`).send({ text: '   ' });
      expect(status).toEqual(400);
      expect(service.createNote).not.toHaveBeenCalled();
    });

    it('should create the note and answer 201 with the id and status', async () => {
      service.createNote.mockResolvedValue({ id: noteId, status: AssetMediaStatus.CREATED });

      const { status, body } = await request(ctx.getHttpServer())
        .post(`/albums/${albumId}/notes`)
        .send({ text: 'Naomi is doing enrolment' });

      expect(status).toEqual(201);
      expect(body).toEqual({ id: noteId, status: 'created' });
      expect(service.createNote).toHaveBeenCalledWith(
        undefined,
        albumId,
        expect.objectContaining({ text: 'Naomi is doing enrolment' }),
      );
    });

    it('should pass an explicit takenAt through as a Date', async () => {
      service.createNote.mockResolvedValue({ id: noteId, status: AssetMediaStatus.DUPLICATE });
      const takenAt = '2026-09-18T12:00:00+12:00';

      const { body } = await request(ctx.getHttpServer())
        .post(`/albums/${albumId}/notes`)
        .send({ text: 'note', takenAt });

      expect(body).toEqual({ id: noteId, status: 'duplicate' });
      expect(service.createNote).toHaveBeenCalledWith(
        undefined,
        albumId,
        expect.objectContaining({ takenAt: new Date(takenAt) }),
      );
    });

    it('should reject a takenAt without a timezone offset', async () => {
      const { status } = await request(ctx.getHttpServer())
        .post(`/albums/${albumId}/notes`)
        .send({ text: 'note', takenAt: '2026-09-18T12:00:00' });
      expect(status).toEqual(400);
      expect(service.createNote).not.toHaveBeenCalled();
    });
  });
});
