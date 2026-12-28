import TestWrapper from '#lib/components/TestWrapper.svelte';
import { getAllAlbumsQuery } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { factory } from '#test/unit/factories.ts';
import { MemoryType, type AlbumResponseDto, type MemoryResponseDto } from '@immich/sdk';
import type { Component } from 'svelte';
import { expect } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import MemoriesPage from './+page.svelte';

// Fork delta guard. Upstream's memory card renders the title only, but the fork's rule engine
// emits a subtitle alongside it (`mapMemory` -> `getMemoryDisplay`; the recent-trip rule's
// "12 photos over 3 days"). Dropping the subtitle from the card orphans both
// `getMemorySubtitle` and the `recent_trip_subtitle` i18n key, with nothing else failing.
const { mockMemoryManager, mockUserPreferencesManager } = vi.hoisted(() => ({
  mockMemoryManager: {
    memories: [] as MemoryResponseDto[],
    total: 0 as number | undefined,
    loading: undefined as Promise<void> | undefined,
    applyPreferences: vi.fn(),
  },
  mockUserPreferencesManager: {
    hasMemoryPreferences: () => false,
    // Gallery fork (album memories D): no `onlyFavorites` any more — memories are read-only.
    memories: { showUpcoming: true },
  },
}));

vi.mock('#lib/managers/memory-manager.svelte.js', () => ({ memoryManager: mockMemoryManager }));
vi.mock('#lib/managers/user-preferences-manager.svelte.js', () => ({
  userPreferencesManager: mockUserPreferencesManager,
}));

vi.mock('#lib/components/layouts/UserPageLayout.svelte', async () => {
  const { default: MockComponent } = await import('#lib/components/spaces/mock-user-page-layout.test-wrapper.svelte');
  return { default: MockComponent };
});

function memory(overrides: Partial<MemoryResponseDto> = {}): MemoryResponseDto {
  return {
    id: 'memory-1',
    ownerId: 'user-1',
    albumId: 'album-1',
    assets: [factory.asset({ id: 'asset-1' })],
    createdAt: '2020-01-01T00:00:00.000Z',
    updatedAt: '2020-01-01T00:00:00.000Z',
    deletedAt: undefined,
    type: MemoryType.OnThisDay,
    data: { year: 2015 },
    isSaved: false,
    memoryAt: '2020-01-01T00:00:00.000Z',
    seenAt: undefined,
    showAt: '2020-01-01T00:00:00.000Z',
    hideAt: undefined,
    ...overrides,
  };
}

// The page reads only `id` and `albumName`; the query's `select` passes every album through with no filter.
const album = (id: string, albumName: string) => ({ id, albumName }) as AlbumResponseDto;

function renderPage(memories: MemoryResponseDto[], albums: AlbumResponseDto[] = [album('album-1', 'Family')]) {
  mockMemoryManager.memories = memories;
  mockMemoryManager.total = memories.length;
  queryClient.setQueryData(getAllAlbumsQuery().queryKey, albums);

  const props = { data: { meta: { title: 'Memories' } } };
  return render(TestWrapper as Component<{ component: typeof MemoriesPage; componentProps: typeof props }>, {
    component: MemoriesPage,
    componentProps: props,
  });
}

describe('Memories page', () => {
  it('renders the rule-aware subtitle the server sends with a memory', async () => {
    await renderPage([memory({ type: MemoryType.Rule, subtitle: 'Coastal weekend', title: 'Recent trip to Lisbon' })]);

    await expect.element(page.getByText('Recent trip to Lisbon')).toBeInTheDocument();
    await expect.element(page.getByText('Coastal weekend')).toBeInTheDocument();
  });

  it('derives the recent-trip subtitle from the rule context when the server sends none', async () => {
    await renderPage([
      memory({
        type: MemoryType.Rule,
        data: { ruleId: 'recent_trip', context: { placeLabel: 'Lisbon, Portugal', assetCount: 12, dayCount: 3 } },
      }),
    ]);

    // Tests run in the `dev` locale, so `$t` echoes the key back. The
    // point of the assertion is that the recent-trip branch of `getMemorySubtitle` is reached
    // and rendered at all — it renders nothing when the fork delta is dropped.
    await expect.element(page.getByText('memory_recent_trip_subtitle')).toBeInTheDocument();
  });

  it('renders no subtitle line for a memory that has none', async () => {
    const { container } = await renderPage([memory({ title: 'Years ago' })]);

    await expect.element(page.getByText('Years ago')).toBeInTheDocument();
    expect(container.querySelectorAll(':scope [data-testid="memory-card"] p')).toHaveLength(1);
  });
});

// Gallery fork (owner, 2026-12-28, album memories D): the screen is one section per album, in album-list
// order, each album heading linking to the album; a memory carries its album (`albumId`).
describe('Memories page album sections', () => {
  it('groups memories into one section per album, in album-list order', async () => {
    await renderPage(
      [
        memory({ id: 'm-b', albumId: 'album-b', title: 'From B' }),
        memory({ id: 'm-a', albumId: 'album-a', title: 'From A' }),
      ],
      [album('album-a', 'First album'), album('album-b', 'Second album')],
    );

    const sections = page.getByTestId('memory-album-section').elements();
    expect(sections).toHaveLength(2);
    expect(sections[0].textContent).toContain('First album');
    expect(sections[0].textContent).toContain('From A');
    expect(sections[0].textContent).not.toContain('From B');
    expect(sections[1].textContent).toContain('Second album');
    expect(sections[1].textContent).toContain('From B');
  });

  it('links each album heading to its album and skips albums that have no memories', async () => {
    await renderPage(
      [memory({ albumId: 'album-a', title: 'In the album' })],
      [album('album-a', 'Family'), album('album-empty', 'Empty album')],
    );

    await expect.element(page.getByRole('link', { name: 'Family' })).toHaveAttribute('href', '/albums/album-a');
    expect(page.getByText('Empty album').query()).toBeNull();
    expect(page.getByTestId('memory-album-section').elements()).toHaveLength(1);
  });

  it('keeps a memory whose album is not in the list under Other', async () => {
    await renderPage(
      [
        memory({ id: 'm-a', albumId: 'album-a', title: 'In album' }),
        memory({ id: 'm-x', albumId: undefined, title: 'No album' }),
      ],
      [album('album-a', 'Family')],
    );

    // tests run in the `dev` locale, so `$t('other')` echoes its key back
    const sections = page.getByTestId('memory-album-section').elements();
    expect(sections).toHaveLength(2);
    expect(sections[1].textContent).toContain('other');
    await expect.element(page.getByText('No album')).toBeInTheDocument();
  });
});
