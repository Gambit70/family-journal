<script lang="ts">
  import { scrollMemory } from '#lib/actions/scroll-memory.svelte.ts';
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import MemoryCard from '#lib/components/memories/MemoryCard.svelte';
  import { memoryManager } from '#lib/managers/memory-manager.svelte.ts';
  import { userPreferencesManager } from '#lib/managers/user-preferences-manager.svelte.ts';
  import MemoriesSettingsModal from '#lib/modals/MemoriesSettingsModal.svelte';
  import { getAllAlbumsQuery } from '#lib/queries/album.query.ts';
  import { createPreloadedQuery } from '#lib/queries/client.ts';
  import { Route } from '#lib/route.ts';
  import { locale } from '#lib/stores/preferences.store.ts';
  import { getAssetMediaUrl, getMemorySubtitle, memoryLaneTitle } from '#lib/utils.ts';
  import { getAltText } from '#lib/utils/thumbnail-util.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import type { AlbumResponseDto, MemoryResponseDto } from '@immich/sdk';
  import { IconButton, LoadingSpinner, modalManager } from '@immich/ui';
  import { mdiTune } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import type { PageData } from './$types';

  type Props = {
    data: PageData;
  };

  const { data }: Props = $props();

  // Gallery fork (owner, 2026-12-28, album memories D): the screen is one section per ALBUM, in album-list
  // order (the Albums page's own query and order), each album title linking to it. A memory carries its
  // album (`albumId`, server DTO C); every listed album is one the viewer is a member of, so the list covers
  // every visible memory. A memory whose album is not in the list (a stale cache, or a legacy row with no
  // album before the Stage E wipe) lands in a trailing "Other" section rather than disappearing.
  const albumsQuery = createPreloadedQuery(() => getAllAlbumsQuery());
  const albums = $derived(albumsQuery.data);

  type AlbumSection = {
    album: AlbumResponseDto | undefined;
    memories: MemoryResponseDto[];
    upcomingCount: number;
  };

  // memories are generated a few days ahead of time, and sorted by `showAt`, so the ones that have
  // not been shown yet come first
  const isUpcoming = (memory: MemoryResponseDto) => !!memory.showAt && new Date(memory.showAt).getTime() > Date.now();

  const toSection = (album: AlbumResponseDto | undefined, memories: MemoryResponseDto[]): AlbumSection => ({
    album,
    memories,
    upcomingCount: memories.filter((memory) => isUpcoming(memory)).length,
  });

  const sections = $derived.by((): AlbumSection[] => {
    const byAlbum: Record<string, MemoryResponseDto[]> = {};
    for (const memory of memoryManager.memories) {
      if (!memory.albumId) {
        continue;
      }
      const list = byAlbum[memory.albumId];
      if (list) {
        list.push(memory);
      } else {
        byAlbum[memory.albumId] = [memory];
      }
    }

    const albumSections = albums.flatMap((album) => {
      const memories = byAlbum[album.id];
      return memories ? [toSection(album, memories)] : [];
    });
    const listed = new Set(albums.map((album) => album.id));
    const other = memoryManager.memories.filter((memory) => !memory.albumId || !listed.has(memory.albumId));

    return other.length > 0 ? [...albumSections, toSection(undefined, other)] : albumSections;
  });

  const handleSettings = async () => {
    const settings = await modalManager.show(MemoriesSettingsModal);
    if (!settings) {
      return;
    }

    userPreferencesManager.memories = settings;
    await memoryManager.applyPreferences();
  };
</script>

<UserPageLayout
  title={data.meta.title}
  description={memoryManager.total === undefined ? undefined : `(${memoryManager.total.toLocaleString($locale)})`}
  {@attach scrollMemory({ routeStartsWith: Route.memories() })}
>
  {#snippet buttons()}
    <div class="flex place-items-center gap-2">
      <IconButton
        shape="round"
        color="secondary"
        variant="ghost"
        indicator={userPreferencesManager.hasMemoryPreferences() ? 'primary' : undefined}
        icon={mdiTune}
        aria-label={$t('filters')}
        onclick={handleSettings}
      />
    </div>
  {/snippet}
  {#if memoryManager.memories.length > 0}
    <div class="flex w-full flex-col gap-8">
      {#each sections as section (section.album?.id ?? 'other')}
        <section class="flex w-full flex-col gap-4" data-testid="memory-album-section">
          <h2 class="text-xl font-semibold">
            {#if section.album}
              <a class="hover:underline" href={Route.viewAlbum({ id: section.album.id })}>{section.album.albumName}</a>
            {:else}
              {$t('other')}
            {/if}
          </h2>
          <div class="grid w-full grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {#if section.upcomingCount > 0}
              <div class="col-span-full outline-none">{$t('memories_upcoming')}</div>
            {/if}
            {#each section.memories as memory, index (memory.id)}
              {#if section.upcomingCount > 0 && index === section.upcomingCount}
                <div class="col-span-full outline-none">{$t('memories_current')}</div>
              {/if}
              <MemoryCard
                class="size-full"
                item={{
                  id: memory.id,
                  title: $memoryLaneTitle(memory),
                  subtitle: getMemorySubtitle(memory, $t),
                  href: Route.viewMemory({ id: memory.id, assetId: memory.assets[0].id }),
                  src: getAssetMediaUrl({ id: memory.assets[0].id, cacheKey: memory.assets[0].thumbhash }),
                  alt: $getAltText(toTimelineAsset(memory.assets[0])),
                  type: memory.type,
                }}
              />
            {/each}
          </div>
        </section>
      {/each}
    </div>
  {:else if memoryManager.loading}
    <div class="flex items-center justify-center py-16">
      <LoadingSpinner size="giant" />
    </div>
  {/if}
</UserPageLayout>
