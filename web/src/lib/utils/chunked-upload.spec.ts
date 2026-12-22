import { sleep, uploadRequest } from '#lib/utils.ts';
import { AssetMediaStatus, completeUpload, getBaseUrl, getUploadStatus, startUpload } from '@immich/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHUNKED_UPLOAD_THRESHOLD, chunkedUpload, shouldUseChunkedUpload } from './chunked-upload.ts';

vi.mock('@immich/sdk', async () => {
  const actual = await vi.importActual<typeof import('@immich/sdk')>('@immich/sdk');
  return {
    ...actual,
    startUpload: vi.fn(),
    getUploadStatus: vi.fn(),
    completeUpload: vi.fn(),
    getBaseUrl: vi.fn(() => '/api'),
  };
});

// the real uploadRequest would need a server, and sleep would make retries take seconds
vi.mock('#lib/utils.ts', { spy: true });

const sessionId = '6f7d1e4a-3b0f-4a36-9a2e-1b6a2f7c9d10';
const checksum = 'a'.repeat(40);
const file = new File(['0123456789'], 'clip.mp4', {
  type: 'video/mp4',
  lastModified: Date.parse('2026-12-20T10:00:00Z'),
});
const created = { sessionId, chunkSize: 4, receivedBytes: 0, size: file.size };
const done = { id: 'asset-1', status: AssetMediaStatus.Created };

const offsets: number[] = [];
const offsetOf = (url: unknown) => Number(new URL(String(url), 'http://test').searchParams.get('offset'));

/** Answers every piece the way the server would: with the offset plus the piece's own length. */
const respondByOffset = () => {
  vi.mocked(uploadRequest).mockImplementation(async (options) => {
    const offset = offsetOf(options.url);
    offsets.push(offset);
    return { data: { receivedBytes: offset + (options.data as Blob).size } as never, status: 200 };
  });
};

describe('shouldUseChunkedUpload', () => {
  it('routes files over 8 MiB in pieces and smaller ones to the single request', () => {
    expect(CHUNKED_UPLOAD_THRESHOLD).toBe(8 * 1024 * 1024);
    expect(shouldUseChunkedUpload(file)).toBe(false);
    expect(shouldUseChunkedUpload(new File([new Uint8Array(CHUNKED_UPLOAD_THRESHOLD + 1)], 'big.mp4'))).toBe(true);
  });
});

describe('chunkedUpload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    offsets.length = 0;
    vi.mocked(sleep).mockResolvedValue(undefined);
    vi.mocked(getBaseUrl).mockReturnValue('/api');
  });

  it('sends the pieces in order from zero, then completes', async () => {
    vi.mocked(startUpload).mockResolvedValue(created as never);
    vi.mocked(completeUpload).mockResolvedValue(done as never);
    respondByOffset();
    const progress: Array<[number, number]> = [];

    await expect(
      chunkedUpload({ file, checksum, onProgress: (loaded, total) => progress.push([loaded, total]) }),
    ).resolves.toEqual(done);

    expect(offsets).toEqual([0, 4, 8]);
    expect(progress.every(([, total]) => total === 10)).toBe(true);
    expect(progress.at(-1)).toEqual([10, 10]);
    expect(startUpload).toHaveBeenCalledWith({
      startUploadDto: expect.objectContaining({
        filename: 'clip.mp4',
        size: 10,
        checksum,
        fileCreatedAt: '2026-12-20T10:00:00.000Z',
      }),
    });
    expect(completeUpload).toHaveBeenCalledWith({ id: sessionId });
  });

  it('carries on from the bytes the server already has', async () => {
    vi.mocked(startUpload).mockResolvedValue({ ...created, receivedBytes: 4 } as never);
    vi.mocked(completeUpload).mockResolvedValue(done as never);
    respondByOffset();

    await chunkedUpload({ file, checksum });

    expect(offsets).toEqual([4, 8]);
  });

  it('retries a failed piece with backoff, re-reading the server’s count first', async () => {
    vi.mocked(startUpload).mockResolvedValue(created as never);
    vi.mocked(completeUpload).mockResolvedValue(done as never);
    vi.mocked(getUploadStatus).mockResolvedValue({ receivedBytes: 4, size: 10 } as never);
    let calls = 0;
    vi.mocked(uploadRequest).mockImplementation(async (options) => {
      const offset = offsetOf(options.url);
      offsets.push(offset);
      calls += 1;
      if (calls === 2) {
        throw new Error('network error');
      }
      return { data: { receivedBytes: offset + (options.data as Blob).size } as never, status: 200 };
    });

    await expect(chunkedUpload({ file, checksum })).resolves.toEqual(done);

    expect(offsets).toEqual([0, 4, 4, 8]);
    expect(getUploadStatus).toHaveBeenCalledWith({ id: sessionId });
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it('takes the server’s count on a 409 and continues from there', async () => {
    vi.mocked(startUpload).mockResolvedValue(created as never);
    vi.mocked(completeUpload).mockResolvedValue(done as never);
    vi.mocked(uploadRequest).mockImplementation(async (options) => {
      const offset = offsetOf(options.url);
      offsets.push(offset);
      if (offset === 4) {
        throw Object.assign(new Error('Conflict'), { statusCode: 409, details: { receivedBytes: 2 } });
      }
      return { data: { receivedBytes: offset + (options.data as Blob).size } as never, status: 200 };
    });

    await expect(chunkedUpload({ file, checksum })).resolves.toEqual(done);

    expect(offsets).toEqual([0, 4, 2, 6]);
  });

  it('stops on a permanent refusal without retrying', async () => {
    vi.mocked(startUpload).mockResolvedValue(created as never);
    vi.mocked(uploadRequest).mockRejectedValue(
      Object.assign(new Error('Payload Too Large'), {
        statusCode: 413,
        details: { message: 'Upload piece is too large' },
      }),
    );

    await expect(chunkedUpload({ file, checksum })).rejects.toMatchObject({ statusCode: 413 });
    expect(uploadRequest).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('stops when the upload is aborted (logging out)', async () => {
    vi.mocked(startUpload).mockResolvedValue(created as never);
    vi.mocked(uploadRequest).mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));

    await expect(chunkedUpload({ file, checksum })).rejects.toThrow('aborted');
    expect(uploadRequest).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('sends the missing bytes when complete reports the file is short', async () => {
    vi.mocked(startUpload).mockResolvedValue(created as never);
    vi.mocked(completeUpload)
      .mockRejectedValueOnce(Object.assign(new Error('Bad Request'), { status: 400, data: { receivedBytes: 6 } }))
      .mockResolvedValue(done as never);
    respondByOffset();

    await expect(chunkedUpload({ file, checksum })).resolves.toEqual(done);

    expect(offsets).toEqual([0, 4, 8, 6]);
    expect(completeUpload).toHaveBeenCalledTimes(2);
  });

  it('retries a complete that failed for a transient reason', async () => {
    vi.mocked(startUpload).mockResolvedValue(created as never);
    vi.mocked(completeUpload)
      .mockRejectedValueOnce(new Error('502'))
      .mockResolvedValue(done as never);
    respondByOffset();

    await expect(chunkedUpload({ file, checksum })).resolves.toEqual(done);

    expect(offsets).toEqual([0, 4, 8]);
    expect(completeUpload).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });
});
