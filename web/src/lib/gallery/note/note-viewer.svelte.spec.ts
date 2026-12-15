import NoteViewer from '#lib/gallery/note/NoteViewer.svelte';
import { AssetTypeEnum, type AssetResponseDto } from '@immich/sdk';
import { expect } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

const note = (description: string): AssetResponseDto =>
  ({
    id: 'note-1',
    type: AssetTypeEnum.Note,
    localDateTime: '2026-09-17T12:00:00.000Z',
    exifInfo: { description },
  }) as unknown as AssetResponseDto;

describe('NoteViewer', () => {
  it('shows the whole note body with its paragraph breaks preserved', async () => {
    const body = 'Naomi is doing enrolment.\n\nWe arrived early.';
    await render(NoteViewer, { asset: note(body) });

    const text = page.getByTestId('note-viewer-text');
    await expect.element(text).toBeInTheDocument();
    expect(text.element().textContent).toBe(body);
    expect(text.element().className).toContain('whitespace-pre-wrap');
  });

  it('shows the note date', async () => {
    await render(NoteViewer, { asset: note('hello') });

    await expect.element(page.getByTestId('note-viewer-date')).toHaveTextContent('Thu, Sep 17, 2026');
  });
});
