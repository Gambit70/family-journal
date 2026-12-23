<script lang="ts">
  import OnEvents from '#lib/components/OnEvents.svelte';
  import type { AssetCursor } from '#lib/components/asset-viewer/AssetViewer.svelte';
  import type { Action } from '#lib/components/asset-viewer/actions/action.ts';
  import { AssetAction } from '#lib/constants.ts';
  import { albumDeleteDestination } from '#lib/gallery/album/album-delete-destination.ts';
  import { dayKey, monthKey, parseMonthParam } from '#lib/gallery/calendar/calendar-month.ts';
  import { albumStackSuccessor } from '#lib/gallery/stack/album-stack-strip.ts';
  import { setViewerSpace, type ViewerSpace } from '#lib/gallery/viewer-space.ts';
  import { assetCacheManager } from '#lib/managers/AssetCacheManager.svelte.ts';
  import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { TimelineManager } from '#lib/managers/timeline-manager/timeline-manager.svelte.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import { websocketEvents } from '#lib/stores/websocket.ts';
  import { handlePromiseError } from '#lib/utils.ts';
  import { navigateToAsset } from '#lib/utils/asset-utils.ts';
  import { handleErrorAsync } from '#lib/utils/handle-error.ts';
  import { lazyComponent } from '#lib/utils/lazy-component.svelte.ts';
  import { navigate } from '#lib/utils/navigation.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import { getAssetInfo, type AlbumResponseDto, type AssetResponseDto, type PersonResponseDto } from '@immich/sdk';
  import { onDestroy, onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';

  interface Props {
    timelineManager: TimelineManager;
    invisible: boolean;
    withStacked?: boolean;
    isShared?: boolean;
    album?: AlbumResponseDto;
    person?: PersonResponseDto;
    removeAction?: AssetAction.UNARCHIVE | AssetAction.ARCHIVE | AssetAction.SET_VISIBILITY_TIMELINE | null;
    spaceId?: string;
    space?: ViewerSpace['space'];
    /** Where closing goes instead of the page minus its asset — e.g. back to the album calendar. */
    closeViewerTo?: string;
  }

  let {
    timelineManager,
    // eslint-disable-next-line no-useless-assignment
    invisible = $bindable(false),
    removeAction,
    withStacked = false,
    isShared = false,
    album,
    person,
    spaceId,
    space,
    closeViewerTo,
  }: Props = $props();
  setViewerSpace(() => ({ spaceId, space }));

  const getAsset = (id: string) => {
    return handleErrorAsync(
      () => assetCacheManager.getAsset({ ...authManager.params, id, spaceId }),
      $t('error_retrieving_asset_information'),
    );
  };

  const getNextAsset = async (currentAsset: AssetResponseDto) => {
    const earlierTimelineAsset = await timelineManager.getEarlierAsset(currentAsset);
    if (!earlierTimelineAsset) {
      return;
    }
    return getAsset(earlierTimelineAsset.id);
  };

  const getPreviousAsset = async (currentAsset: AssetResponseDto) => {
    const laterTimelineAsset = await timelineManager.getLaterAsset(currentAsset);
    if (!laterTimelineAsset) {
      return;
    }
    return getAsset(laterTimelineAsset.id);
  };

  let assetCursor = $state<AssetCursor>({
    current: assetViewerManager.asset!,
    previousAsset: undefined,
    nextAsset: undefined,
  });

  const loadCloseAssets = async (currentAsset: AssetResponseDto) => {
    const [nextAsset, previousAsset] = await Promise.all([getNextAsset(currentAsset), getPreviousAsset(currentAsset)]);

    assetCursor = {
      current: currentAsset,
      nextAsset,
      previousAsset,
    };
  };

  //TODO: replace this with async derived in svelte 6
  $effect(() => {
    const asset = assetViewerManager.asset;
    if (asset) {
      handlePromiseError(loadCloseAssets(asset));
    }
  });

  const handleRandom = async () => {
    const randomAsset = await timelineManager.getRandomAsset();
    if (!randomAsset) {
      return;
    }

    await navigate({ targetRoute: 'current', assetId: randomAsset.id });
    return { id: randomAsset.id };
  };

  const handleClose = async (assetId: string) => {
    invisible = true;
    assetViewerManager.gridScrollTarget = { at: assetId };
    // A route supplied by the page replaces the default "same page minus the asset" — the album
    // calendar uses it so a day opened from the calendar closes back to that month, not the day list.
    if (closeViewerTo) {
      await goto(closeViewerTo);
      return;
    }
    await navigate({
      targetRoute: 'current',
      assetId: null,
      assetGridRouteSearchParams: assetViewerManager.gridScrollTarget,
    });
  };

  const onAlbumRemoveAssets = async ({ assetIds, albumIds }: { assetIds: string[]; albumIds: string[] }) => {
    if (!!album && albumIds.includes(album.id) && assetIds.includes(assetCursor.current.id)) {
      // eslint-disable-next-line @typescript-eslint/no-unused-expressions
      (await navigateToAsset(await albumStackSuccessor(album.id, assetCursor.current))) ||
        (await navigateToAsset(assetCursor?.nextAsset)) ||
        (await navigateToAsset(assetCursor?.previousAsset)) ||
        (await handleClose(assetCursor.current.id));
    }
  };

  // Gallery (owner, 2026-12-24): where a delete in an album leaves to — the day's grid when that day
  // still has other photos, otherwise the album. Undefined outside an album (nothing to derive it from).
  const albumDeleteRoute = (asset: TimelineAsset): string | undefined => {
    if (!album) {
      return undefined;
    }
    const month = timelineManager.getTimelineMonthByAssetId(asset.id);
    const day = month?.findTimelineDayForAsset(asset);
    const calendarMonth = parseMonthParam(page.url.searchParams.get('calendar'));
    return albumDeleteDestination({
      albumId: album.id,
      day: month && day ? dayKey(month.yearMonth.year, month.yearMonth.month, day.day) : undefined,
      hasOtherAssetsThatDay: (day?.getAssets().length ?? 0) > 1,
      calendarMonth: calendarMonth ? monthKey(calendarMonth) : undefined,
    });
  };

  const moveOnAfterRemoval = async (action: Action) => {
    // must update manager before performing any navigation
    timelineManager.removeAssets([action.asset.id]);

    // find the next asset to show or close the viewer
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    (await navigateToAsset(assetCursor?.nextAsset)) ||
      (await navigateToAsset(assetCursor?.previousAsset)) ||
      (await handleClose(action.asset.id));
  };

  const handlePreAction = async (action: Action) => {
    switch (action.type) {
      case AssetAction.TRASH:
      case AssetAction.DELETE: {
        // Gallery (owner, 2026-12-24): in an album the viewer leaves the photo BEFORE the delete is sent
        // (DeleteAction awaits this) — to the day's grid if that day has other photos, otherwise the
        // album. Advancing to the next photo / closing onto the deleted id left the page rendering a
        // photo that was already gone: on the phone that surfaced as SvelteKit's
        // "Error - Something went wrong / Internal Error" card.
        const route = albumDeleteRoute(action.asset);
        if (route) {
          // Remove from the timeline as well (the day view already excludes it once the delete lands).
          await goto(route);
          timelineManager.removeAssets([action.asset.id]);
          break;
        }
        await moveOnAfterRemoval(action);
        break;
      }
      case removeAction:
      case AssetAction.RESTORE:
      case AssetAction.ARCHIVE:
      case AssetAction.SET_VISIBILITY_LOCKED:
      case AssetAction.SET_VISIBILITY_TIMELINE: {
        await moveOnAfterRemoval(action);
        break;
      }
      // no default
    }
  };
  const handleAction = (action: Action) => {
    switch (action.type) {
      case AssetAction.ARCHIVE:
      case AssetAction.UNARCHIVE: {
        timelineManager.upsertAssets([action.asset]);
        break;
      }
      // no default
    }
  };
  const handleUndoDelete = async (assets: TimelineAsset[]) => {
    timelineManager.upsertAssets(assets);
    if (assets.length === 0) {
      return;
    }

    const restoredAsset = assets[0];
    const asset = await getAssetInfo({ ...authManager.params, id: restoredAsset.id, spaceId });
    assetViewerManager.setAsset(asset);
    await navigate({ targetRoute: 'current', assetId: restoredAsset.id });
  };

  const handleUpdateOrUpload = (asset: AssetResponseDto) => {
    if (asset.id === assetCursor.current.id) {
      void loadCloseAssets(asset);
    }
  };

  onMount(() => {
    const unsubscribes = [
      websocketEvents.on('on_upload_success', (asset: AssetResponseDto) => handleUpdateOrUpload(asset)),
      websocketEvents.on('on_asset_update', (asset: AssetResponseDto) => handleUpdateOrUpload(asset)),
    ];
    return () => {
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
    };
  });

  onDestroy(() => {
    assetCacheManager.invalidate();
  });

  // Mounting the viewer through `{#await}` leaves it permanently unreactive on reopen.
  // See lazyComponent().
  const LazyAssetViewer = lazyComponent(() => import('#lib/components/asset-viewer/AssetViewer.svelte'));
</script>

<OnEvents {onAlbumRemoveAssets} />

{#if LazyAssetViewer.current}
  {const AssetViewer = $derived(LazyAssetViewer.current)}
  <AssetViewer
    {withStacked}
    cursor={assetCursor}
    {isShared}
    {album}
    {person}
    onAssetChange={(asset) => {
      timelineManager?.upsertAssets([toTimelineAsset(asset)]);
    }}
    preAction={handlePreAction}
    onAction={(action) => {
      handleAction(action);
      assetCacheManager.invalidate();
    }}
    onUndoDelete={handleUndoDelete}
    onRandom={handleRandom}
    onClose={handleClose}
  />
{/if}
