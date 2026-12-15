import NoteThumbnail from '#lib/gallery/note/NoteThumbnail.svelte';
import * as sdk from '@immich/sdk';
import { expect } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

// Spec-local mock of the one SDK call the card makes (see recent-spaces.spec.ts for why it lives here).
vi.mock('@immich/sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@immich/sdk')>()),
  getAssetInfo: vi.fn(),
}));
const sdkMock = vi.mocked(sdk);

vi.mock('#lib/managers/auth-manager.svelte.js', () => ({ authManager: { params: {} } }));

const noteInfo = (description: string) => ({ id: 'note-1', exifInfo: { description } }) as never;

describe('NoteThumbnail', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('shows the opening of the note body fetched for the asset', async () => {
    sdkMock.getAssetInfo.mockResolvedValueOnce(noteInfo('Naomi is doing enrolment.\n\nWe arrived early.'));

    await render(NoteThumbnail, { assetId: 'note-1' });

    await expect.element(page.getByTestId('note-thumbnail-text')).toHaveTextContent(
      'Naomi is doing enrolment. We arrived early.',
    );
    expect(sdkMock.getAssetInfo).toHaveBeenCalledWith(expect.objectContaining({ id: 'note-1' }));
  });

  it('labels the card as a note', async () => {
    sdkMock.getAssetInfo.mockResolvedValueOnce(noteInfo('hello'));

    await render(NoteThumbnail, { assetId: 'note-1' });

    // The dev locale renders the key itself.
    await expect.element(page.getByTestId('note-thumbnail')).toHaveTextContent('hello note_card_label');
  });
});
