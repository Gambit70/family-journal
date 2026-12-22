import { describe, expect, it } from 'vitest';
import { makeUploadThumbnail } from './upload-thumbnail';

const makeImageFile = async (width: number, height: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#336699';
  context.fillRect(0, 0, width, height);
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((result) => resolve(result!), 'image/png'));
  return new File([blob], 'photo.png', { type: 'image/png' });
};

const decode = (dataUrl: string) =>
  new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error('preview did not decode'));
    image.src = dataUrl;
  });

describe('makeUploadThumbnail', () => {
  it('makes a small JPEG preview from a photo, with its longest edge at most 160 px', async () => {
    const file = await makeImageFile(800, 600);

    const preview = await makeUploadThumbnail(file);

    expect(preview).toMatch(/^data:image\/jpeg;base64,/);
    const decoded = await decode(preview!);
    expect(decoded.width).toBe(160);
    expect(decoded.height).toBe(120);
  });

  it('returns undefined for a file that is neither an image nor a video', async () => {
    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(makeUploadThumbnail(file)).resolves.toBeUndefined();
  });

  it('returns undefined for bytes the browser cannot draw, without throwing', async () => {
    const file = new File([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], 'broken.png', { type: 'image/png' });
    await expect(makeUploadThumbnail(file)).resolves.toBeUndefined();
  });
});
