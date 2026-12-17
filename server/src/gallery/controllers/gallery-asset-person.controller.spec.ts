import request from 'supertest';
import { GalleryAssetPersonController } from 'src/gallery/controllers/gallery-asset-person.controller.js';
import { AlbumPersonService } from 'src/gallery/services/album-person.service.js';
import { ControllerContext, controllerSetup, mockBaseService } from 'test/utils.js';

describe(GalleryAssetPersonController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(AlbumPersonService);
  const assetId = '00000000-0000-4000-8000-000000000001';
  // UUID v7, like the row ids immich_uuid_v7() generates (a v4-only validator rejects these).
  const personId = '01a28595-44e9-740f-88cb-dc4e6561b413';
  const person = { id: personId, name: 'Alex' };

  beforeAll(async () => {
    ctx = await controllerSetup(GalleryAssetPersonController, [{ provide: AlbumPersonService, useValue: service }]);
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    ctx.reset();
  });

  describe('PUT /assets/:id/people', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).put(`/assets/${assetId}/people`).send({ personIds: [] });
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('should reject an invalid asset id', async () => {
      const { status } = await request(ctx.getHttpServer()).put('/assets/invalid/people').send({ personIds: [] });
      expect(status).toEqual(400);
      expect(service.setAssetPeople).not.toHaveBeenCalled();
    });

    it('should reject a person id that is not a uuid', async () => {
      const { status } = await request(ctx.getHttpServer())
        .put(`/assets/${assetId}/people`)
        .send({ personIds: ['not-a-uuid'] });
      expect(status).toEqual(400);
      expect(service.setAssetPeople).not.toHaveBeenCalled();
    });

    it('should set the tags and return the resulting ones', async () => {
      service.setAssetPeople.mockResolvedValue([person]);

      const { status, body } = await request(ctx.getHttpServer())
        .put(`/assets/${assetId}/people`)
        .send({ personIds: [personId] });

      expect(status).toEqual(200);
      expect(body).toEqual([person]);
      expect(service.setAssetPeople).toHaveBeenCalledWith(
        undefined,
        assetId,
        expect.objectContaining({ personIds: [personId] }),
      );
    });
  });
});
