import AlbumPeoplePanel from '#lib/gallery/album-people/AlbumPeoplePanel.svelte';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import { AlbumUserRole, type AlbumResponseDto, type AssetResponseDto } from '@immich/sdk';
import { modalManager } from '@immich/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

vi.mock('#lib/managers/auth-manager.svelte.js', () => ({
  authManager: { authenticated: true, isSharedLink: false, user: { id: 'me' } },
}));

vi.mock('@immich/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@immich/ui')>();
  return { ...actual, modalManager: { ...actual.modalManager, show: vi.fn() } };
});

const assetWith = (names: string[]) =>
  ({
    id: 'asset-1',
    taggedPeople: names.map((name, index) => ({ id: `p${index + 1}`, name })),
  }) as unknown as AssetResponseDto;

// `me` is the owner when `owner`, an editor/viewer when given a role, and a stranger otherwise.
const albumWith = (role?: AlbumUserRole | 'owner') => {
  const users =
    role === 'owner'
      ? [{ user: { id: 'me', name: 'Me' }, role: AlbumUserRole.Owner }]
      : [
          { user: { id: 'owner-1', name: 'Owner' }, role: AlbumUserRole.Owner },
          ...(role ? [{ user: { id: 'me', name: 'Me' }, role }] : []),
        ];
  return {
    id: 'album-1',
    albumUsers: users,
    people: [{ id: 'p1', name: 'Alex' }],
  } as unknown as AlbumResponseDto;
};

describe('AlbumPeoplePanel', () => {
  beforeEach(() => {
    vi.mocked(modalManager.show).mockClear();
  });

  it('shows the album people tagged on the memory', async () => {
    await renderWithTooltips(AlbumPeoplePanel, { asset: assetWith(['Alex', 'Sam']), album: null });

    const chips = page.getByTestId('album-people-chip');
    await expect.element(chips.nth(0)).toHaveTextContent('Alex');
    await expect.element(chips.nth(1)).toHaveTextContent('Sam');
  });

  it('renders nothing when there are no tags and no album to tag from', async () => {
    await renderWithTooltips(AlbumPeoplePanel, { asset: assetWith([]), album: null });

    await expect.element(page.getByTestId('album-people-section')).not.toBeInTheDocument();
  });

  it('lets an album owner open the picker, pre-ticked with the current tags', async () => {
    await renderWithTooltips(AlbumPeoplePanel, { asset: assetWith(['Alex']), album: albumWith('owner') });

    await userEvent.click(page.getByRole('button', { name: 'album_people_tag' }));

    expect(modalManager.show).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        album: expect.objectContaining({ id: 'album-1' }),
        assetIds: ['asset-1'],
        initialPersonIds: ['p1'],
      }),
    );
  });

  it('lets an album editor tag as well', async () => {
    await renderWithTooltips(AlbumPeoplePanel, { asset: assetWith([]), album: albumWith(AlbumUserRole.Editor) });

    await expect.element(page.getByRole('button', { name: 'album_people_tag' })).toBeInTheDocument();
  });

  it('shows the chips but no tag button to a viewer of the album', async () => {
    await renderWithTooltips(AlbumPeoplePanel, { asset: assetWith(['Alex']), album: albumWith(AlbumUserRole.Viewer) });

    await expect.element(page.getByTestId('album-people-chip').first()).toHaveTextContent('Alex');
    await expect.element(page.getByRole('button', { name: 'album_people_tag' })).not.toBeInTheDocument();
  });

  it('shows the tag button to a non-owner the server lets edit (space editor)', async () => {
    await renderWithTooltips(AlbumPeoplePanel, { asset: assetWith([]), album: albumWith(), canEdit: true });

    await expect.element(page.getByRole('button', { name: 'album_people_tag' })).toBeInTheDocument();
  });
});
