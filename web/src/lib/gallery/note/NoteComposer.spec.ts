import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import { AssetMediaStatus, type AlbumResponseDto } from '@immich/sdk';
import { toastManager } from '@immich/ui';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

vi.mock('@immich/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@immich/ui')>();
  return {
    ...actual,
    toastManager: { success: vi.fn(), info: vi.fn(), primary: vi.fn(), warning: vi.fn(), danger: vi.fn() },
  };
});

// Loaded after the sdk mock (browser mode: a static import would link to the real SDK first).
let NoteComposer: typeof import('./NoteComposer.svelte').default;
beforeAll(async () => {
  NoteComposer = (await import('./NoteComposer.svelte')).default;
});

const alex = { id: 'p1', name: 'Alex' };
const sam = { id: 'p2', name: 'Sam' };
const album = {
  id: 'album-1',
  albumName: 'Kids',
  albumUsers: [],
  people: [alex, sam],
} as unknown as AlbumResponseDto;

const todayKey = () => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

describe('NoteComposer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sdkMock.getAlbumPeople.mockResolvedValue([alex, sam]);
    sdkMock.createNote.mockResolvedValue({ id: 'note-1', status: AssetMediaStatus.Created });
    sdkMock.setAssetPeople.mockResolvedValue([]);
  });

  it('defaults the date to today, lists the album people and keeps Save disabled until there is text', async () => {
    await renderWithTooltips(NoteComposer, { album, onClose: vi.fn() });

    const date = page.getByTestId('note-composer-date').element() as HTMLInputElement;
    expect(date.value).toBe(todayKey());
    await expect.element(page.getByRole('checkbox', { name: 'Alex' })).toBeInTheDocument();
    await expect.element(page.getByTestId('note-composer-save')).toBeDisabled();
  });

  it('saves a note with the picked date, trims the text, refreshes the album and closes', async () => {
    const onClose = vi.fn();
    const emit = vi.spyOn(eventManager, 'emit');
    await renderWithTooltips(NoteComposer, { album, onClose });

    await userEvent.fill(page.getByTestId('note-composer-date'), '2026-12-17');
    await userEvent.fill(page.getByTestId('note-composer-text'), '  A lovely day  ');
    await userEvent.click(page.getByTestId('note-composer-save'));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sdkMock.createNote).toHaveBeenCalledWith({
      id: 'album-1',
      // Noon local on the picked day, sent as the UTC instant the API requires.
      createNoteDto: { text: 'A lovely day', takenAt: new Date('2026-12-17T12:00:00').toISOString() },
    });
    expect(sdkMock.setAssetPeople).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith('AlbumAddAssets', { assetIds: ['note-1'], albumIds: ['album-1'] });
    expect(vi.mocked(toastManager.success)).toHaveBeenCalledWith('album_note_created');
  });

  it('tags the new note with the chosen people', async () => {
    const onClose = vi.fn();
    await renderWithTooltips(NoteComposer, { album, onClose });

    await userEvent.fill(page.getByTestId('note-composer-text'), 'A lovely day');
    await userEvent.click(page.getByRole('checkbox', { name: 'Sam' }));
    await userEvent.click(page.getByTestId('note-composer-save'));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sdkMock.setAssetPeople).toHaveBeenCalledWith({ id: 'note-1', setAssetPeopleDto: { personIds: ['p2'] } });
  });

  it('reports a duplicate note instead of creating a second one', async () => {
    const onClose = vi.fn();
    sdkMock.createNote.mockResolvedValue({ id: 'note-1', status: AssetMediaStatus.Duplicate });
    await renderWithTooltips(NoteComposer, { album, onClose });

    await userEvent.fill(page.getByTestId('note-composer-text'), 'A lovely day');
    await userEvent.click(page.getByTestId('note-composer-save'));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(vi.mocked(toastManager.info)).toHaveBeenCalledWith('album_note_duplicate');
  });

  it('shows the failure and stays open when the note cannot be saved', async () => {
    const onClose = vi.fn();
    sdkMock.createNote.mockRejectedValue(new Error('boom'));
    await renderWithTooltips(NoteComposer, { album, onClose });

    await userEvent.fill(page.getByTestId('note-composer-text'), 'A lovely day');
    await userEvent.click(page.getByTestId('note-composer-save'));

    await expect.element(page.getByTestId('note-composer-failure')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
