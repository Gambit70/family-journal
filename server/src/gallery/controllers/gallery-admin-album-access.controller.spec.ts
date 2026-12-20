import request from 'supertest';
import { AlbumUserRole } from 'src/enum.js';
import {
  GalleryAdminAlbumAccessController,
  GalleryAdminAlbumListController,
} from 'src/gallery/controllers/gallery-admin-album-access.controller.js';
import { AdminAlbumAccessService } from 'src/gallery/services/admin-album-access.service.js';
import { ControllerContext, controllerSetup, mockBaseService } from 'test/utils.js';

// Admin album access (2026-12-20): route wiring, validation and auth decoration of the admin user
// record's album list. The rules themselves are in admin-album-access.service.spec.ts.
describe(GalleryAdminAlbumAccessController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(AdminAlbumAccessService);
  const userId = '00000000-0000-4000-8000-000000000011';
  const albumId = '00000000-0000-4000-8000-000000000021';
  const album = { albumId, albumName: 'Naomi & Gemma', role: AlbumUserRole.Editor };

  beforeAll(async () => {
    ctx = await controllerSetup(GalleryAdminAlbumAccessController, [
      { provide: AdminAlbumAccessService, useValue: service },
    ]);
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    ctx.reset();
  });

  describe('GET /admin/users/:id/albums', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).get(`/admin/users/${userId}/albums`);
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('should reject an invalid user id', async () => {
      const { status } = await request(ctx.getHttpServer()).get('/admin/users/invalid/albums');
      expect(status).toEqual(400);
      expect(service.list).not.toHaveBeenCalled();
    });

    it('should return the albums of the user', async () => {
      service.list.mockResolvedValue([album]);

      const { status, body } = await request(ctx.getHttpServer()).get(`/admin/users/${userId}/albums`);

      expect(status).toEqual(200);
      expect(body).toEqual([album]);
      expect(service.list).toHaveBeenCalledWith(undefined, userId);
    });
  });

  describe('PUT /admin/users/:id/albums/:albumId', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).put(`/admin/users/${userId}/albums/${albumId}`).send({ role: 'viewer' });
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('should reject an invalid album id', async () => {
      const { status } = await request(ctx.getHttpServer())
        .put(`/admin/users/${userId}/albums/invalid`)
        .send({ role: 'viewer' });
      expect(status).toEqual(400);
      expect(service.setRole).not.toHaveBeenCalled();
    });

    it('should reject a role that is not an album role', async () => {
      const { status } = await request(ctx.getHttpServer())
        .put(`/admin/users/${userId}/albums/${albumId}`)
        .send({ role: 'superuser' });
      expect(status).toEqual(400);
      expect(service.setRole).not.toHaveBeenCalled();
    });

    it('should set the role and answer the membership', async () => {
      service.setRole.mockResolvedValue(album);

      const { status, body } = await request(ctx.getHttpServer())
        .put(`/admin/users/${userId}/albums/${albumId}`)
        .send({ role: 'editor' });

      expect(status).toEqual(200);
      expect(body).toEqual(album);
      expect(service.setRole).toHaveBeenCalledWith(undefined, userId, albumId, { role: 'editor' });
    });
  });

  describe('DELETE /admin/users/:id/albums/:albumId', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).delete(`/admin/users/${userId}/albums/${albumId}`);
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('should remove the access and answer 204', async () => {
      service.remove.mockResolvedValue(undefined);

      const { status } = await request(ctx.getHttpServer()).delete(`/admin/users/${userId}/albums/${albumId}`);

      expect(status).toEqual(204);
      expect(service.remove).toHaveBeenCalledWith(undefined, userId, albumId);
    });
  });
});

describe(GalleryAdminAlbumListController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(AdminAlbumAccessService);
  const album = { albumId: '00000000-0000-4000-8000-000000000021', albumName: 'Naomi & Gemma' };

  beforeAll(async () => {
    ctx = await controllerSetup(GalleryAdminAlbumListController, [
      { provide: AdminAlbumAccessService, useValue: service },
    ]);
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    ctx.reset();
  });

  describe('GET /admin/albums', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).get('/admin/albums');
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('should return every album for the create-user picker', async () => {
      service.listAll.mockResolvedValue([album]);

      const { status, body } = await request(ctx.getHttpServer()).get('/admin/albums');

      expect(status).toEqual(200);
      expect(body).toEqual([album]);
      expect(service.listAll).toHaveBeenCalledWith(undefined);
    });
  });
});
