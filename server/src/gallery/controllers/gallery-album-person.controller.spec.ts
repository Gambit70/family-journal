import request from 'supertest';
import { GalleryAlbumPersonController } from 'src/gallery/controllers/gallery-album-person.controller.js';
import { AlbumPersonService } from 'src/gallery/services/album-person.service.js';
import { ControllerContext, controllerSetup, mockBaseService } from 'test/utils.js';

describe(GalleryAlbumPersonController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(AlbumPersonService);
  const albumId = '00000000-0000-4000-8000-000000000001';
  // UUID v7, like the row ids immich_uuid_v7() generates (a v4-only validator rejects these).
  const personId = '01a28595-44e9-740f-88cb-dc4e6561b413';
  const person = { id: personId, name: 'Alex' };

  beforeAll(async () => {
    ctx = await controllerSetup(GalleryAlbumPersonController, [{ provide: AlbumPersonService, useValue: service }]);
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    ctx.reset();
  });

  describe('GET /albums/:id/people', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).get(`/albums/${albumId}/people`);
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('should reject an invalid album id', async () => {
      const { status } = await request(ctx.getHttpServer()).get('/albums/invalid/people');
      expect(status).toEqual(400);
      expect(service.list).not.toHaveBeenCalled();
    });

    it('should return the album people', async () => {
      service.list.mockResolvedValue([person]);

      const { status, body } = await request(ctx.getHttpServer()).get(`/albums/${albumId}/people`);

      expect(status).toEqual(200);
      expect(body).toEqual([person]);
      expect(service.list).toHaveBeenCalledWith(undefined, albumId);
    });
  });

  describe('POST /albums/:id/people', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).post(`/albums/${albumId}/people`).send({ name: 'Alex' });
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('should reject an empty name', async () => {
      const { status } = await request(ctx.getHttpServer()).post(`/albums/${albumId}/people`).send({ name: '   ' });
      expect(status).toEqual(400);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('should trim the name, create it and answer 201', async () => {
      service.create.mockResolvedValue(person);

      const { status, body } = await request(ctx.getHttpServer())
        .post(`/albums/${albumId}/people`)
        .send({ name: '  Alex  ' });

      expect(status).toEqual(201);
      expect(body).toEqual(person);
      expect(service.create).toHaveBeenCalledWith(undefined, albumId, expect.objectContaining({ name: 'Alex' }));
    });
  });

  describe('PATCH /albums/:id/people/:personId', () => {
    it('should reject an invalid person id', async () => {
      const { status } = await request(ctx.getHttpServer())
        .patch(`/albums/${albumId}/people/invalid`)
        .send({ name: 'Alex' });
      expect(status).toEqual(400);
      expect(service.update).not.toHaveBeenCalled();
    });

    it('should rename the person', async () => {
      service.update.mockResolvedValue({ id: personId, name: 'Alexa' });

      const { status, body } = await request(ctx.getHttpServer())
        .patch(`/albums/${albumId}/people/${personId}`)
        .send({ name: 'Alexa' });

      expect(status).toEqual(200);
      expect(body).toEqual({ id: personId, name: 'Alexa' });
      expect(service.update).toHaveBeenCalledWith(
        undefined,
        albumId,
        personId,
        expect.objectContaining({ name: 'Alexa' }),
      );
    });
  });

  describe('DELETE /albums/:id/people/:personId', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).delete(`/albums/${albumId}/people/${personId}`);
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('should answer 204 and remove the person', async () => {
      const { status } = await request(ctx.getHttpServer()).delete(`/albums/${albumId}/people/${personId}`);
      expect(status).toEqual(204);
      expect(service.remove).toHaveBeenCalledWith(undefined, albumId, personId);
    });
  });
});
