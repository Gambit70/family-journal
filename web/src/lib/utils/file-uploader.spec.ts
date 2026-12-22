import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { uploadManager } from '#lib/managers/upload-manager.svelte.ts';
import { uploadAssetsStore } from '#lib/stores/upload.ts';
import { UploadState } from '#lib/types.ts';
import { uploadRequest } from '#lib/utils.ts';
import { CHUNKED_UPLOAD_THRESHOLD, chunkedUpload } from '#lib/utils/chunked-upload.ts';
import { getVideoDuration } from '#lib/utils/video-cap.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { AssetMediaStatus, AssetUploadAction, type AssetMediaResponseDto } from '@immich/sdk';
import { toastManager } from '@immich/ui';
import { get } from 'svelte/store';
import { beforeEach, describe, expect, vi } from 'vitest';
import { fileUploadHandler } from './file-uploader';

vi.mock('#lib/utils.ts', { spy: true });

// Gallery (2026-12-22): the chunked path and the video cap have their own specs — here they are checked for
// their routing only (a file over 8 MiB goes in pieces; a clip over 2 minutes is refused before any upload).
vi.mock('@immich/sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@immich/sdk')>();
  return {
    ...actual,
    checkBulkUpload: vi.fn(async ({ assetBulkUploadCheckDto }) => ({
      results: assetBulkUploadCheckDto.assets.map((asset) => ({ id: asset.id, action: AssetUploadAction.Accept })),
    })),
  };
});

vi.mock('#lib/utils/chunked-upload.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/utils/chunked-upload.ts')>();
  return { ...actual, chunkedUpload: vi.fn() };
});

vi.mock('#lib/utils/video-cap.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/utils/video-cap.ts')>();
  return { ...actual, getVideoDuration: vi.fn(async () => undefined) };
});

vi.mock('#lib/utils/upload-thumbnail.ts', () => ({ makeUploadThumbnail: vi.fn(async () => undefined) }));

describe('fileUploader error handling', () => {
  const newFile = () => new File(['content'], `${crypto.randomUUID()}.jpg`, { type: 'image/jpeg' });
  const mockUserObject = factory.user();
  const mockError = new Error('Upload failed');
  const mockUploadResponse = { id: 'mock-id', status: AssetMediaStatus.Created } as AssetMediaResponseDto;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(uploadManager, 'getExtensions').mockReturnValue(['.jpg']);
    uploadAssetsStore.reset();
    authManager.reset();
  });

  for (const [name, mockUser] of [
    ['logged-in users', true],
    ['anonymous users', false],
  ] as const) {
    describe(`for ${name}`, () => {
      beforeEach(() => {
        if (mockUser) {
          authManager.setUser(mockUserObject);
        }
      });

      test(`should transition successful uploads to done`, async () => {
        vi.mocked(uploadRequest).mockResolvedValue({ status: 200, data: mockUploadResponse });

        await fileUploadHandler({ files: [newFile()] });

        const items = get(uploadAssetsStore);
        expect(items.length).toBe(1);
        expect(items[0].state).toBe(UploadState.DONE);
      });

      test('should capture errors', async ({ logger }) => {
        vi.mocked(uploadRequest).mockRejectedValue(mockError);

        await fileUploadHandler({ files: [newFile()] });

        const items = get(uploadAssetsStore);
        expect(items.length).toBe(1);
        expect(items[0].state).toBe(UploadState.ERROR);
        expect(logger.error).toHaveBeenCalledWith(/Upload failed/);
      });
    });
  }

  test('should suppress errors on logout', async () => {
    authManager.setUser(mockUserObject);
    authManager.setPreferences(factory.preferences());
    vi.mocked(uploadRequest).mockImplementationOnce(() => {
      authManager.reset();
      return Promise.reject(mockError);
    });

    await fileUploadHandler({ files: [newFile()] });

    const items = get(uploadAssetsStore);
    expect(items.length).toBe(1);
    expect(items[0].state).toBe(UploadState.STARTED);
  });
});

describe('fileUploadHandler — chunked routing and the video cap', () => {
  const mockUploadResponse = { id: 'mock-id', status: AssetMediaStatus.Created } as AssetMediaResponseDto;
  const bigVideo = (size = CHUNKED_UPLOAD_THRESHOLD + 1) =>
    new File([new Uint8Array(size)], `big-${crypto.randomUUID()}.mp4`, { type: 'video/mp4' });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(uploadManager, 'getExtensions').mockReturnValue(['.jpg', '.mp4']);
    uploadAssetsStore.reset();
    authManager.reset();
    authManager.setUser(factory.user());
    vi.mocked(getVideoDuration).mockResolvedValue(undefined);
  });

  test('sends a file over 8 MiB through the chunked path and not the single request', async () => {
    vi.mocked(chunkedUpload).mockResolvedValue(mockUploadResponse);
    const file = bigVideo();

    const ids = await fileUploadHandler({ files: [file] });

    expect(ids).toEqual(['mock-id']);
    expect(chunkedUpload).toHaveBeenCalledTimes(1);
    const params = vi.mocked(chunkedUpload).mock.calls[0][0];
    expect(params.file.size).toBe(file.size);
    expect(params.checksum).toMatch(/^[0-9a-f]{40}$/);
    expect(uploadRequest).not.toHaveBeenCalled();
    expect(get(uploadAssetsStore)[0].state).toBe(UploadState.DONE);
  });

  test('keeps a small file on the single request', async () => {
    vi.mocked(uploadRequest).mockResolvedValue({ status: 200, data: mockUploadResponse });
    const file = new File([new Uint8Array(CHUNKED_UPLOAD_THRESHOLD)], `${crypto.randomUUID()}.jpg`, {
      type: 'image/jpeg',
    });

    const ids = await fileUploadHandler({ files: [file] });

    expect(ids).toEqual(['mock-id']);
    expect(chunkedUpload).not.toHaveBeenCalled();
    expect(uploadRequest).toHaveBeenCalledTimes(1);
  });

  test('refuses a video over 2 minutes before anything is sent', async () => {
    const warning = vi.spyOn(toastManager, 'warning').mockReturnValue(undefined as never);
    vi.mocked(getVideoDuration).mockResolvedValue(121);

    const ids = await fileUploadHandler({ files: [new File(['x'], 'long.mp4', { type: 'video/mp4' })] });

    expect(ids).toEqual([]);
    expect(get(uploadAssetsStore)).toEqual([]);
    expect(chunkedUpload).not.toHaveBeenCalled();
    expect(uploadRequest).not.toHaveBeenCalled();
    // the dictionary is not loaded in tests, so the translator resolves the key itself
    expect(warning).toHaveBeenCalledWith('upload_video_too_long');
    warning.mockRestore();
  });
});
