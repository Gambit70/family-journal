import UserSidebar from '#lib/components/shared-components/side-bar/UserSidebar.svelte';
import { expect } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

const mockPage = vi.hoisted(() => ({ url: new URL('https://gallery.test/photos') }));
vi.mock('$app/state', () => ({ page: mockPage }));

const mocks = vi.hoisted(() => ({
  authManager: {
    preferences: {
      folders: { enabled: false, sidebarWeb: false },
      memories: { enabled: true, sidebarWeb: true },
      people: { enabled: false, sidebarWeb: false },
      recentlyAdded: { sidebarWeb: false },
      sharedLinks: { enabled: false, sidebarWeb: false },
      tags: { enabled: false, sidebarWeb: false },
    },
  },
  featureFlagsManager: {
    value: {
      map: false,
      search: false,
      trash: false,
    },
  },
}));

vi.mock('#lib/components/sidebar/sidebar-shell.svelte', async () => {
  const module = await import('#lib/gallery/__mocks__/sidebar-shell.stub.svelte');
  return { default: module.default };
});

vi.mock('#lib/components/shared-components/side-bar/BottomInfo.svelte', async () => {
  const module = await import('#lib/gallery/__mocks__/noop-component.svelte');
  return { default: module.default };
});

vi.mock('#lib/components/shared-components/side-bar/rail-storage.svelte', async () => {
  const module = await import('#lib/gallery/__mocks__/rail-storage.stub.svelte');
  return { default: module.default };
});

vi.mock('#lib/components/shared-components/side-bar/RecentAlbums.svelte', async () => {
  const module = await import('#lib/gallery/__mocks__/noop-component.svelte');
  return { default: module.default };
});

vi.mock('#lib/managers/auth-manager.svelte.js', () => ({
  authManager: mocks.authManager,
}));

vi.mock('#lib/managers/feature-flags-manager.svelte.js', () => ({
  featureFlagsManager: mocks.featureFlagsManager,
}));

vi.mock('#lib/components/sidebar/sidebar-nav-item.svelte', async () => {
  const module = await import('#lib/gallery/__mocks__/sidebar-nav-item.stub.svelte');
  return { default: module.default };
});

vi.mock('#lib/components/sidebar/sidebar-nav-group.svelte', async () => {
  const module = await import('#lib/gallery/__mocks__/navbar-group.stub.svelte');
  return { default: module.default };
});

const sidebarMocks = vi.hoisted(() => ({
  sidebarModeStore: {
    layout: 'expanded' as 'overlay' | 'rail' | 'expanded',
    hoverExpanded: false,
    railExpanded: false,
  },
}));

vi.mock('#lib/stores/sidebar-mode.svelte.js', () => ({ sidebarModeStore: sidebarMocks.sidebarModeStore }));

describe('UserSidebar', () => {
  beforeEach(() => {
    mocks.authManager.preferences.memories.enabled = true;
    mocks.authManager.preferences.memories.sidebarWeb = true;
    mockPage.url = new URL('https://gallery.test/photos');
    sidebarMocks.sidebarModeStore.layout = 'expanded';
    sidebarMocks.sidebarModeStore.hoverExpanded = false;
    sidebarMocks.sidebarModeStore.railExpanded = false;
  });

  // Album-scoped navigation (owner decision, 2026-12-21): the sidebar keeps Albums, Memories,
  // Map, Favorites, Recently added and Trash; the library-level pages are dropped (their routes
  // redirect to /albums), so none of their links may render here.
  it('drops the library-level pages from the sidebar', async () => {
    await render(UserSidebar);

    for (const name of [
      'photos',
      'explore',
      'people',
      'tags',
      'folders',
      'archive',
      'locked_folder',
      'sharing',
      'shared_links',
      'spaces',
      'utilities',
      'import',
    ]) {
      await expect.element(page.getByRole('link', { name: new RegExp(`^${name}$`, 'i') })).not.toBeInTheDocument();
    }

    await expect.element(page.getByRole('link', { name: /^albums$/i })).toHaveAttribute('href', '/albums');
    await expect.element(page.getByRole('link', { name: /^favorites$/i })).toHaveAttribute('href', '/favorites');
  });

  it('shows a memories link under Library when memories are enabled and the sidebar is on', async () => {
    mocks.authManager.preferences.memories.enabled = true;
    mocks.authManager.preferences.memories.sidebarWeb = true;

    await render(UserSidebar);

    await expect.element(page.getByRole('link', { name: /^memories$/i })).toHaveAttribute('href', '/memories');
  });

  it('hides the memories link when memories are disabled, even with the sidebar on', async () => {
    mocks.authManager.preferences.memories.enabled = false;
    mocks.authManager.preferences.memories.sidebarWeb = true;

    await render(UserSidebar);

    await expect.element(page.getByRole('link', { name: /^memories$/i })).not.toBeInTheDocument();
  });

  it('hides the memories link when the sidebar preference is off, even with memories enabled', async () => {
    mocks.authManager.preferences.memories.enabled = true;
    mocks.authManager.preferences.memories.sidebarWeb = false;

    await render(UserSidebar);

    await expect.element(page.getByRole('link', { name: /^memories$/i })).not.toBeInTheDocument();
  });

  // Rail mode collapses to icons only, so BottomInfo's full storage bar is swapped for the
  // compact RailStorage indicator; hovering/focusing floats the rail back open first.
  //
  // RecentAlbums is mocked to the same generic noop-component stub as BottomInfo (it's always
  // rendered by sidebar-nav-item.stub.svelte's unconditional `{#if items}`), so its one instance
  // is a fixed baseline in every case below; BottomInfo's presence is read off the count on top
  // of that baseline, not off `getBy`, which would throw on the pre-existing multiple matches.
  describe('bottom storage indicator', () => {
    it('renders the compact rail storage indicator when collapsed to a rail', async () => {
      sidebarMocks.sidebarModeStore.layout = 'rail';
      sidebarMocks.sidebarModeStore.hoverExpanded = false;
      sidebarMocks.sidebarModeStore.railExpanded = false;

      await render(UserSidebar);

      await expect.element(page.getByTestId('rail-storage-stub')).toBeInTheDocument();
      expect(page.getByTestId('noop-component').elements()).toHaveLength(1);
    });

    it('renders BottomInfo when the rail is hover-expanded', async () => {
      sidebarMocks.sidebarModeStore.layout = 'rail';
      sidebarMocks.sidebarModeStore.hoverExpanded = true;
      sidebarMocks.sidebarModeStore.railExpanded = true;

      await render(UserSidebar);

      await expect.element(page.getByTestId('rail-storage-stub')).not.toBeInTheDocument();
      expect(page.getByTestId('noop-component').elements()).toHaveLength(2);
    });

    it('renders BottomInfo in the expanded layout', async () => {
      sidebarMocks.sidebarModeStore.layout = 'expanded';

      await render(UserSidebar);

      await expect.element(page.getByTestId('rail-storage-stub')).not.toBeInTheDocument();
      expect(page.getByTestId('noop-component').elements()).toHaveLength(2);
    });
  });
});
