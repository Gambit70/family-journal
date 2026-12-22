import { NotFoundException } from '@nestjs/common';
import request from 'supertest';
import { AssetMediaStatus } from 'src/dtos/asset-media-response.dto.js';
import type { AssetMediaCreateDto } from 'src/dtos/asset-media.dto.js';
import { GalleryUploadController } from 'src/gallery/controllers/gallery-upload.controller.js';
import { GalleryUploadService, UPLOAD_CHUNK_SIZE } from 'src/gallery/services/gallery-upload.service.js';
import { AssetMediaService } from 'src/services/asset-media.service.js';
import type { UploadFile } from 'src/types.js';
import { authStub } from 'test/fixtures/auth.stub.js';
import { ControllerContext, controllerSetup, mockBaseService } from 'test/utils.js';

// Chunked upload controller (2026-12-22): route shape, auth, validation and the bridge from `complete` to
// AssetMediaService.uploadAsset. The behaviour lives in gallery-upload.service.spec.ts.
describe(GalleryUploadController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(GalleryUploadService);
  const assetMediaService = mockBaseService(AssetMediaService);
  const sessionId = '6f7d1e4a-3b0f-4a36-9a2e-1b6a2f7c9d10';

  const startBody = {
    filename: 'VID_0001.mp4',
    size: 10,
    fileCreatedAt: '2026-12-20T10:00:00.000Z',
    fileModifiedAt: '2026-12-20T10:00:00.000Z',
    checksum: 'a'.repeat(40),
  };

  beforeAll(async () => {
    ctx = await controllerSetup(GalleryUploadController, [
      { provide: GalleryUploadService, useValue: service },
      { provide: AssetMediaService, useValue: assetMediaService },
    ]);
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    assetMediaService.resetAllMocks();
    ctx.reset();
    ctx.authenticate.mockResolvedValue(authStub.user1);
  });

  describe('POST /uploads', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).post('/uploads').send(startBody);
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('should reject a body that is not a valid start', async () => {
      const { status } = await request(ctx.getHttpServer())
        .post('/uploads')
        .send({ ...startBody, checksum: 'not-a-checksum' });
      expect(status).toEqual(400);
    });

    it('should answer 201 with the session', async () => {
      service.startUpload.mockResolvedValue({
        sessionId,
        chunkSize: UPLOAD_CHUNK_SIZE,
        receivedBytes: 0,
        size: 10,
      });

      const { status, body } = await request(ctx.getHttpServer()).post('/uploads').send(startBody);

      expect(status).toEqual(201);
      expect(body).toEqual({ sessionId, chunkSize: UPLOAD_CHUNK_SIZE, receivedBytes: 0, size: 10 });
      expect(service.startUpload).toHaveBeenCalledWith(
        authStub.user1,
        expect.objectContaining({ filename: 'VID_0001.mp4', size: 10 }),
      );
    });
  });

  describe('GET /uploads', () => {
    it('should list the caller’s unfinished uploads', async () => {
      service.listUploads.mockResolvedValue([]);

      const { status, body } = await request(ctx.getHttpServer()).get('/uploads');

      expect(status).toEqual(200);
      expect(body).toEqual([]);
      expect(service.listUploads).toHaveBeenCalledWith(authStub.user1);
    });

    it('should reject a malformed session id', async () => {
      const { status } = await request(ctx.getHttpServer()).get('/uploads/not-a-uuid');
      expect(status).toEqual(400);
    });
  });

  describe('GET /uploads/:id', () => {
    it('should answer with the bytes received', async () => {
      service.getUploadStatus.mockResolvedValue({ receivedBytes: 5, size: 10 });

      const { status, body } = await request(ctx.getHttpServer()).get(`/uploads/${sessionId}`);

      expect(status).toEqual(200);
      expect(body).toEqual({ receivedBytes: 5, size: 10 });
    });

    it('should pass a missing session through as 404', async () => {
      service.getUploadStatus.mockRejectedValue(new NotFoundException('Upload not found'));

      const { status } = await request(ctx.getHttpServer()).get(`/uploads/${sessionId}`);
      expect(status).toEqual(404);
    });
  });

  describe('PUT /uploads/:id/data', () => {
    it('should pass the offset, the raw body and its length to the service', async () => {
      service.appendChunk.mockResolvedValue({ receivedBytes: 5 });

      const { status, body } = await request(ctx.getHttpServer())
        .put(`/uploads/${sessionId}/data?offset=0`)
        .set('content-type', 'application/octet-stream')
        .send(Buffer.from('hello'));

      expect(status).toEqual(200);
      expect(body).toEqual({ receivedBytes: 5 });
      expect(service.appendChunk).toHaveBeenCalledWith(authStub.user1, sessionId, 0, expect.anything(), 5);
    });

    it('should reject a missing or negative offset', async () => {
      expect(
        (await request(ctx.getHttpServer()).put(`/uploads/${sessionId}/data`).send(Buffer.from('x'))).status,
      ).toEqual(400);
      expect(
        (await request(ctx.getHttpServer()).put(`/uploads/${sessionId}/data?offset=-1`).send(Buffer.from('x'))).status,
      ).toEqual(400);
    });
  });

  describe('POST /uploads/:id/complete', () => {
    it('should finish through AssetMediaService.uploadAsset and answer 200', async () => {
      const dto = { filename: 'VID_0001.mp4' } as AssetMediaCreateDto;
      const file = { uuid: 'u', size: 10 } as UploadFile;
      service.completeUpload.mockImplementation(async (_auth, _id, upload) => upload(dto, file));
      assetMediaService.uploadAsset.mockResolvedValue({ id: 'asset-1', status: AssetMediaStatus.CREATED });

      const { status, body } = await request(ctx.getHttpServer()).post(`/uploads/${sessionId}/complete`);

      expect(status).toEqual(200);
      expect(body).toEqual({ id: 'asset-1', status: AssetMediaStatus.CREATED });
      expect(assetMediaService.uploadAsset).toHaveBeenCalledWith(authStub.user1, dto, file);
    });

    it('should answer duplicate as 200 too', async () => {
      service.completeUpload.mockImplementation(async (_auth, _id, upload) =>
        upload({} as AssetMediaCreateDto, {} as UploadFile),
      );
      assetMediaService.uploadAsset.mockResolvedValue({ id: 'asset-1', status: AssetMediaStatus.DUPLICATE });

      const { status, body } = await request(ctx.getHttpServer()).post(`/uploads/${sessionId}/complete`);

      expect(status).toEqual(200);
      expect(body).toEqual({ id: 'asset-1', status: AssetMediaStatus.DUPLICATE });
    });
  });

  describe('DELETE /uploads/:id', () => {
    it('should cancel the session and answer 204', async () => {
      service.cancelUpload.mockResolvedValue();

      const { status } = await request(ctx.getHttpServer()).delete(`/uploads/${sessionId}`);

      expect(status).toEqual(204);
      expect(service.cancelUpload).toHaveBeenCalledWith(authStub.user1, sessionId);
    });
  });

  describe('GET /uploads/:id/preview', () => {
    it('should be an authenticated route and pass a missing preview through as 404', async () => {
      service.getPreview.mockRejectedValue(new NotFoundException('No preview for this upload'));

      const { status } = await request(ctx.getHttpServer()).get(`/uploads/${sessionId}/preview`);

      expect(ctx.authenticate).toHaveBeenCalled();
      expect(status).toEqual(404);
    });
  });
});
