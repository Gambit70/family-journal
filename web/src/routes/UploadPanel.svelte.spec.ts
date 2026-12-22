import { uploadAssetsStore } from '#lib/stores/upload.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

// Gallery (2026-12-22): the paused reminder in the upload panel — an unfinished upload is listed with its
// preview, progress, album and a Dismiss button (chunked-upload-design-2026-12-22.md §5.5).
const { mockListUploads, mockCancelUpload, mockAuth } = vi.hoisted(() => ({
  mockListUploads: vi.fn(),
  mockCancelUpload: vi.fn(),
  mockAuth: { authenticated: true },
}));

vi.mock('@immich/sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@immich/sdk')>();
  return { ...actual, listUploads: mockListUploads, cancelUpload: mockCancelUpload, getBaseUrl: () => '/api' };
});

vi.mock('#lib/managers/auth-manager.svelte.ts', () => ({ authManager: mockAuth }));
vi.mock('#lib/utils/file-uploader.ts', () => ({
  uploadExecutionQueue: { concurrency: 2 },
  fileUploadHandler: vi.fn(),
}));
vi.mock('#lib/utils/wakelock.svelte.ts', () => ({
  acquireWakeLock: vi.fn(async () => {}),
  releaseWakeLock: vi.fn(),
}));

let UploadPanel: typeof import('./UploadPanel.svelte').default;
beforeAll(async () => {
  UploadPanel = (await import('./UploadPanel.svelte')).default;
});

const paused = {
  sessionId: '6f7d1e4a-3b0f-4a36-9a2e-1b6a2f7c9d10',
  filename: 'clip.mp4',
  size: 1000,
  receivedBytes: 250,
  albumId: 'de861c80-186e-4af7-b4f8-1f1e26d1ec39',
  albumName: 'Naomi & Gemma',
  createdAt: '2026-12-22T03:30:00.000Z',
  hasPreview: true,
};

describe('UploadPanel — the paused reminder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    uploadAssetsStore.reset();
    mockAuth.authenticated = true;
  });

  it('lists an unfinished upload with its picture, progress, album and a Dismiss button', async () => {
    mockListUploads.mockResolvedValue([paused]);
    mockCancelUpload.mockResolvedValue(undefined);

    renderWithTooltips(UploadPanel, {});

    await vi.waitFor(() => expect(page.getByTestId('upload-paused-item').elements()).toHaveLength(1));
    await expect
      .element(page.getByTestId('upload-paused-preview'))
      .toHaveAttribute('src', `/api/uploads/${paused.sessionId}/preview`);
    await expect.element(page.getByTestId('upload-paused-name')).toHaveTextContent('clip.mp4');
    const progress = page.getByTestId('upload-paused-progress').element();
    expect(progress.textContent).toContain('25%');
    expect(progress.textContent).toContain('Naomi & Gemma');

    mockListUploads.mockResolvedValue([]);
    await userEvent.click(page.getByTestId('upload-paused-dismiss'));

    await vi.waitFor(() => expect(mockCancelUpload).toHaveBeenCalledWith({ id: paused.sessionId }));
    await vi.waitFor(() => expect(page.getByTestId('upload-paused-item').elements()).toHaveLength(0));
  });

  it('shows nothing when nothing is uploading or paused', async () => {
    mockListUploads.mockResolvedValue([]);

    renderWithTooltips(UploadPanel, {});

    await vi.waitFor(() => expect(mockListUploads).toHaveBeenCalled());
    expect(page.getByTestId('upload-paused-item').elements()).toHaveLength(0);
    expect(page.getByTestId('upload-paused-list').elements()).toHaveLength(0);
  });
});
