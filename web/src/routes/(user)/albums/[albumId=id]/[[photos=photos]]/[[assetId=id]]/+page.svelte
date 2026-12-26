<script lang="ts">
  import { scrollMemoryClearer } from '#lib/actions/scroll-memory.svelte.ts';
  import ActionMenuItem from '#lib/components/ActionMenuItem.svelte';
  import HeaderActionButton from '#lib/components/HeaderActionButton.svelte';
  import OnEvents from '#lib/components/OnEvents.svelte';
  import AlbumDescription from '#lib/components/album-page/AlbumDescription.svelte';
  import AlbumMap from '#lib/components/album-page/AlbumMap.svelte';
  import AlbumSharedSpaceLinks from '#lib/components/album-page/AlbumSharedSpaceLinks.svelte';
  import AlbumSummary from '#lib/components/album-page/AlbumSummary.svelte';
  import AlbumTitle from '#lib/components/album-page/AlbumTitle.svelte';
  import ActivityStatus from '#lib/components/asset-viewer/ActivityStatus.svelte';
  import ActivityViewer from '#lib/components/asset-viewer/ActivityViewer.svelte';
  import ControlAppBar from '#lib/components/shared-components/ControlAppBar.svelte';
  import UserAvatar from '#lib/components/shared-components/UserAvatar.svelte';
  import ButtonContextMenu from '#lib/components/shared-components/context-menu/ButtonContextMenu.svelte';
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import AssetSelectControlBar from '#lib/components/timeline/AssetSelectControlBar.svelte';
  import Timeline from '#lib/components/timeline/Timeline.svelte';
  import ChangeDate from '#lib/components/timeline/actions/ChangeDateAction.svelte';
  import ChangeDescription from '#lib/components/timeline/actions/ChangeDescriptionAction.svelte';
  import ChangeLocation from '#lib/components/timeline/actions/ChangeLocationAction.svelte';
  import DeleteAssets from '#lib/components/timeline/actions/DeleteAssetsAction.svelte';
  import DownloadAction from '#lib/components/timeline/actions/DownloadAction.svelte';
  import FavoriteAction from '#lib/components/timeline/actions/FavoriteAction.svelte';
  import RotateAction from '#lib/components/timeline/actions/RotateAction.svelte';
  import SelectAllAssets from '#lib/components/timeline/actions/SelectAllAction.svelte';
  import SetVisibilityAction from '#lib/components/timeline/actions/SetVisibilityAction.svelte';
  import { AlbumPageViewMode } from '#lib/constants.ts';
  import LinkAlbumToSpaceMenuOption from '#lib/gallery/LinkAlbumToSpaceMenuOption.svelte';
  import ArchiveAction from '#lib/gallery/actions/ArchiveAction.svelte';
  import AlbumAddMenu from '#lib/gallery/album-add/AlbumAddMenu.svelte';
  import AlbumPeopleBulkOption from '#lib/gallery/album-people/AlbumPeopleBulkOption.svelte';
  import AlbumPeopleMenuOption from '#lib/gallery/album-people/AlbumPeopleMenuOption.svelte';
  import AlbumDeletedPhotosModal from '#lib/gallery/album/AlbumDeletedPhotosModal.svelte';
  import { monthKey, monthKeyOfDate, parseMonthParam } from '#lib/gallery/calendar/calendar-month.ts';
  import FilteredTimeline from '#lib/gallery/filtered-timeline/FilteredTimeline.svelte';
  import {
    createAlbumPickerFilters,
    createAlbumTimeline,
    isSingleDay,
  } from '#lib/gallery/filtered-timeline/album-timeline.ts';
  import AlbumStackBulkActions from '#lib/gallery/stack/AlbumStackBulkActions.svelte';
  import AlbumStackEvents from '#lib/gallery/stack/AlbumStackEvents.svelte';
  import AlbumStackMenuOptions from '#lib/gallery/stack/AlbumStackMenuOptions.svelte';
  import { activityManager } from '#lib/managers/activity-manager.svelte.ts';
  import { AssetMultiSelectManager, assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { registerAlbumContext } from '#lib/managers/command-context-manager.svelte.ts';
  import { TimelineManager } from '#lib/managers/timeline-manager/timeline-manager.svelte.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import {
    deleteAlbumMutation,
    getAlbumInfoQuery,
    invalidateAlbum,
    updateAlbumInfoMutation,
  } from '#lib/queries/album.query.ts';
  import { createPreloadedQuery, executeMutation } from '#lib/queries/client.ts';
  import { getUserConfigQuery } from '#lib/queries/config-user.query.ts';
  import { Route } from '#lib/route.ts';
  import { getAlbumActions, getAlbumAssetsActions, isAlbumEditor, isAlbumOwner } from '#lib/services/album.service.ts';
  import { getGlobalActions } from '#lib/services/app.service.ts';
  import { getAssetBulkActions } from '#lib/services/asset.service.ts';
  import { rememberLastAlbum } from '#lib/stores/last-album.ts';
  import { SlideshowNavigation, SlideshowState, slideshowStore } from '#lib/stores/slideshow.store.ts';
  import { handlePromiseError } from '#lib/utils.ts';
  import { buildAlbumAssetPickerOptions } from '#lib/utils/album-filter-options.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { isAlbumsRoute, navigate, type AssetGridRouteSearchParams } from '#lib/utils/navigation.ts';
  import { AlbumUserRole } from '@immich/sdk';
  import {
    ActionButton,
    Button,
    CommandPaletteDefaultProvider,
    Icon,
    IconButton,
    Link,
    modalManager,
  } from '@immich/ui';
  import {
    mdiAccountEye,
    mdiAccountEyeOutline,
    mdiAccountPlusOutline,
    mdiArrowLeft,
    mdiDotsHorizontal,
    mdiDotsVertical,
    mdiImageOutline,
    mdiImagePlusOutline,
    mdiLink,
    mdiPlus,
    mdiPresentationPlay,
    mdiTrashCanOutline,
  } from '@mdi/js';
  import { onDestroy, onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { fly } from 'svelte/transition';
  import { goto, onNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import type { PageProps } from './$types';

  let { params }: PageProps = $props();

  // The calendar route reopens on this album by default, so opening the album at all remembers it.
  onMount(() => {
    rememberLastAlbum(params.albumId);
  });

  // The Calendar link carries the month of the day being viewed (the day filter's `from`), so coming
  // back from a day lands on that month instead of the newest one.
  const calendarMonth = $derived(monthKeyOfDate(page.url.searchParams.get('from')));

  const queries = {
    config: createPreloadedQuery(getUserConfigQuery),
    album: createPreloadedQuery(() => getAlbumInfoQuery(params.albumId)),
  };
  const config = $derived(queries.config.data);
  const album = $derived(queries.album.data);

  // A day opened from the calendar carries `calendar=YYYY-MM`: BOTH backs (the viewer's and this
  // page's own) return to that month instead of the day list / the albums list, and the album
  // header is hidden so the album's description cannot read as a caption on the day (Phase E).
  const calendarReturnRoute = $derived.by(() => {
    const month = parseMonthParam(page.url.searchParams.get('calendar'));
    return month && album ? Route.albumCalendar({ id: album.id, month: monthKey(month) }) : undefined;
  });
  let { slideshowState, slideshowNavigation } = slideshowStore;
  let oldAt: AssetGridRouteSearchParams | null | undefined = $state();
  let viewMode: AlbumPageViewMode = $state(AlbumPageViewMode.VIEW);
  let timelineManager = $state<TimelineManager>() as TimelineManager;
  let showAlbumUsers = $derived(timelineManager?.showAssetOwners ?? false);

  const timelineMultiSelectManager = new AssetMultiSelectManager();
  const filtered = createAlbumTimeline({
    name: 'album-detail',
    getAlbum: () => album,
    getTimelineManager: () => timelineManager,
    isBrowse: () => viewMode === AlbumPageViewMode.VIEW,
    ownerNamesFromAlbumUsers: true,
  });
  const picker = createAlbumPickerFilters();

  // Uniform day view (owner, 2026-12-21): a single-day filter (the calendar day) lays that day's
  // memories out as same-size boxes instead of justified rows.
  const uniformDayLayout = $derived(viewMode === AlbumPageViewMode.VIEW && isSingleDay(filtered.filters));

  const handleFavorite = async () => {
    try {
      await activityManager.toggleLike();
    } catch (error) {
      handleError(error, $t('errors.cant_change_asset_favorite'));
    }
  };

  const handleStartSlideshow = async () => {
    const asset =
      $slideshowNavigation === SlideshowNavigation.Shuffle
        ? await timelineManager.getRandomAsset()
        : timelineManager.months[0]?.timelineDays[0]?.viewerAssets[0]?.asset;
    if (asset) {
      handlePromiseError(
        assetViewerManager.setAssetId(asset.id).then(() => ($slideshowState = SlideshowState.PlaySlideshow)),
      );
    }
  };

  const handleEscape = async () => {
    // Search mode unmounts <Timeline>, so `timelineManager` is undefined here on a directly-loaded
    // `?q=` URL — dereferencing it below would throw before anything else ran. Escape clears the
    // search instead, matching the space timeline's handler.
    if (filtered.showSearchResults) {
      filtered.clearSearch();
      return;
    }
    timelineManager.suspendTransitions = true;
    if (viewMode === AlbumPageViewMode.SELECT_THUMBNAIL) {
      viewMode = AlbumPageViewMode.VIEW;
      return;
    }
    if (viewMode === AlbumPageViewMode.SELECT_ASSETS) {
      await handleCloseSelectAssets();
      return;
    }
    if (assetViewerManager.isViewing) {
      return;
    }
    if (assetMultiSelectManager.selectionActive) {
      assetMultiSelectManager.clear();
      return;
    }
    await goto(Route.albums());
  };

  const refreshAlbum = () => invalidateAlbum(album.id);

  const setModeToView = async () => {
    timelineManager.suspendTransitions = true;
    viewMode = AlbumPageViewMode.VIEW;
    await navigate(
      { targetRoute: 'current', assetId: null, assetGridRouteSearchParams: { at: oldAt?.at } },
      { replace: true, forceNavigate: true },
    );
    oldAt = null;
  };

  const handleCloseSelectAssets = async () => {
    timelineMultiSelectManager.clear();
    await setModeToView();
  };

  const handleSetVisibility = (assetIds: string[]) => {
    filtered.onSetVisibility(assetIds);
  };

  const onAlbumRemoveAssets = async ({ assetIds, albumIds }: { assetIds: string[]; albumIds: string[] }) => {
    if (albumIds.includes(album.id)) {
      await handleRemoveAssets(assetIds);
    }
  };

  const handleRemoveAssets = async (assetIds: string[]) => {
    filtered.onAssetDelete(assetIds);
    await refreshAlbum();
  };

  const handleUndoRemoveAssets = async (assets: TimelineAsset[]) => {
    filtered.onUndoDelete(assets);
    await refreshAlbum();
  };

  const handleUpdateThumbnail = async (assetId: string) => {
    if (viewMode !== AlbumPageViewMode.SELECT_THUMBNAIL) {
      return;
    }

    await updateThumbnail(assetId);

    viewMode = AlbumPageViewMode.VIEW;
    assetMultiSelectManager.clear();
  };

  const updateThumbnailUsingCurrentSelection = async () => {
    if (assetMultiSelectManager.assets.length !== 1) {
      return;
    }

    const [firstAsset] = assetMultiSelectManager.assets;
    assetMultiSelectManager.clear();
    await updateThumbnail(firstAsset.id);
  };

  const updateThumbnail = (assetId: string) =>
    executeMutation(
      () =>
        updateAlbumInfoMutation({
          success: { toast: 'album_cover_updated' },
          error: { toast: 'errors.unable_to_update_album_cover' },
        }),
      [{ id: album.id, updateAlbumDto: { albumThumbnailAssetId: assetId } }],
    );

  onNavigate(async ({ to, shallow, type }) => {
    if (shallow && type === 'goto') return;

    if (!isAlbumsRoute(to?.route.id) && album.assetCount === 0 && !album.albumName) {
      await executeMutation(() => deleteAlbumMutation({}), [{ id: album.id }]);
    }
  });

  registerAlbumContext(() => album);
  filtered.registerSelectionContext({
    canAct: () => viewMode === AlbumPageViewMode.VIEW,
    getAssets: () => (viewMode === AlbumPageViewMode.VIEW ? assetMultiSelectManager.assets : []),
    canAddToAlbum: () => viewMode === AlbumPageViewMode.VIEW,
    getOnDelete: () =>
      viewMode === AlbumPageViewMode.VIEW && (timelineManager || filtered.showSearchResults)
        ? handleRemoveAssets
        : undefined,
    getOnUndoDelete: () =>
      viewMode === AlbumPageViewMode.VIEW && (timelineManager || filtered.showSearchResults)
        ? handleUndoRemoveAssets
        : undefined,
  });

  // Navigating straight from one album to a sibling keeps this component alive (only the route param
  // changes), so album-scoped local state is re-seeded by hand. `pre` so the switch re-seeds the
  // controller before its URL effect sees the new URL.
  let shownAlbumId: string | undefined;
  $effect.pre(() => {
    const id = album.id;
    if (shownAlbumId === undefined || id === shownAlbumId) {
      shownAlbumId = id;
      return;
    }

    shownAlbumId = id;
    filtered.reset();
    picker.reset();
    timelineMultiSelectManager.clear();
    assetMultiSelectManager.clear();
    viewMode = AlbumPageViewMode.VIEW;
    oldAt = null;
  });

  const albumHasViewers = $derived(album.albumUsers.some(({ role }) => role === AlbumUserRole.Viewer));
  const containsEditors = $derived(album?.shared && album.albumUsers.some(({ role }) => role === AlbumUserRole.Editor));
  const albumUsers = $derived(showAlbumUsers && containsEditors ? album.albumUsers.map(({ user }) => user) : []);

  $effect(() => {
    if (!album.isActivityEnabled && activityManager.commentCount === 0) {
      assetViewerManager.closeActivityPanel();
    }
  });

  const options = $derived.by(() => {
    if (viewMode === AlbumPageViewMode.SELECT_ASSETS) {
      return buildAlbumAssetPickerOptions(album.id, picker.filters);
    }
    return filtered.options;
  });

  const isShared = $derived(viewMode !== AlbumPageViewMode.SELECT_ASSETS && album.albumUsers.length > 1);

  $effect(() => {
    if (assetViewerManager.isViewing || !isShared) {
      return;
    }

    handlePromiseError(activityManager.init(album.id));
  });

  onDestroy(() => activityManager.reset());

  const isOwned = $derived(isAlbumOwner(album));

  let showActivityStatus = $derived(
    album.albumUsers.length > 1 &&
      !assetViewerManager.isViewing &&
      (album.isActivityEnabled || activityManager.commentCount > 0),
  );
  const isEditor = $derived(isAlbumEditor(album));

  const isSelectionMode = $derived(
    viewMode === AlbumPageViewMode.SELECT_ASSETS || viewMode === AlbumPageViewMode.SELECT_THUMBNAIL,
  );
  const singleSelect = $derived(
    viewMode !== AlbumPageViewMode.SELECT_ASSETS && viewMode === AlbumPageViewMode.SELECT_THUMBNAIL,
  );
  const showArchiveIcon = $derived(viewMode !== AlbumPageViewMode.SELECT_ASSETS);
  const onSelect = ({ id }: { id: string }) => {
    if (viewMode !== AlbumPageViewMode.SELECT_ASSETS) {
      void handleUpdateThumbnail(id);
    }
  };
  const currentAssetIntersection = $derived(
    viewMode === AlbumPageViewMode.SELECT_ASSETS ? timelineMultiSelectManager : assetMultiSelectManager,
  );

  const onAlbumAddAssets = async ({ albumIds }: { albumIds: string[]; assetIds: string[] }) => {
    if (!albumIds.includes(album.id)) {
      return;
    }

    timelineMultiSelectManager.clear();
    await setModeToView();
  };

  const { Cast } = $derived(getGlobalActions($t));
  const Actions = $derived(getAlbumActions($t, album));
  const { AddAssets, Upload } = $derived(getAlbumAssetsActions($t, album, timelineMultiSelectManager.assets));

  const Close = $derived({
    title: $t('go_back'),
    icon: mdiArrowLeft,
    onAction: handleEscape,
    $if: () => !assetViewerManager.isViewing,
    shortcuts: { key: 'Escape' },
  });
</script>

<OnEvents {onAlbumAddAssets} {onAlbumRemoveAssets} onAssetsDelete={() => refreshAlbum()} />
<AlbumStackEvents albumId={album.id} {timelineManager} />

<CommandPaletteDefaultProvider name={$t('album')} actions={[AddAssets, Upload, Close, ...Object.values(Actions)]} />

<div class="flex overflow-hidden" {@attach scrollMemoryClearer({ routeStartsWith: Route.albums() })}>
  <div class="relative w-full shrink">
    <FilteredTimeline
      controller={filtered}
      mainClass="relative h-dvh overflow-hidden px-2 pt-(--control-bar-height) max-md:pt-(--control-bar-height-md) md:px-6"
      testId="discovery-timeline"
      surface
      {picker}
      picking={viewMode === AlbumPageViewMode.SELECT_ASSETS}
      searchResults={{ isShared }}
      filteredEmpty={{
        message:
          viewMode === AlbumPageViewMode.SELECT_ASSETS
            ? $t('space_album_no_photos_to_add_match_filters')
            : $t('space_album_no_photos_match_filters'),
        clearLabel: $t('space_album_clear_all_filters'),
      }}
      isFilteredEmpty={filtered.isLoadedEmpty &&
        (viewMode === AlbumPageViewMode.SELECT_ASSETS ? picker.activeCount : filtered.activeFilterCount) > 0}
    >
      <Timeline
        enableRouting={viewMode === AlbumPageViewMode.SELECT_ASSETS ? false : true}
        {album}
        {albumUsers}
        bind:timelineManager
        {options}
        uniformLayout={uniformDayLayout}
        assetInteraction={currentAssetIntersection}
        {isShared}
        {isSelectionMode}
        {singleSelect}
        {showArchiveIcon}
        {onSelect}
        onEscape={handleEscape}
        withStacked={true}
        closeViewerTo={calendarReturnRoute}
        {...filtered.timelineProps}
      >
        {#if viewMode !== AlbumPageViewMode.SELECT_ASSETS}
          {#if viewMode !== AlbumPageViewMode.SELECT_THUMBNAIL && !calendarReturnRoute}
            <!-- ALBUM TITLE (hidden on a calendar day — Phase E: the album description must not read
                 as that day's caption) -->
            <section class="pt-8 md:pt-24">
              <AlbumTitle id={album.id} albumName={album.albumName} isEditor={isOwned} />

              {#if album.assetCount > 0}
                <AlbumSummary {album} />
              {/if}

              <div class="my-2 flex items-center gap-2">
                <Link
                  href={Route.albumCalendar({ id: album.id, month: calendarMonth })}
                  underline={false}
                  class="text-sm font-medium"
                >
                  {$t('album_calendar')}
                </Link>
              </div>

              <!-- rbac-6: owner-only — the server populates album.sharedSpaceLinks only for
                   the album owner, so this self-hides for every other caller. -->
              <AlbumSharedSpaceLinks {album} />

              <!-- ALBUM MEMBERS (Gallery, owner 2026-12-24): shown to the owner even when nobody else is in the
                   album ("Private — only you" + Add people), and to everyone once it is shared — membership
                   must not be hidden behind a share icon / the Options menu. -->
              {#if isOwned || album.albumUsers.length > 1 || album.hasSharedLink}
                <div class="my-3 flex flex-wrap items-center gap-x-2 gap-y-1">
                  {#if album.albumUsers.length > 1 || album.hasSharedLink}
                    <button
                      class="flex gap-x-1"
                      type="button"
                      onclick={(event) => Actions.Options.onAction({ event, action: Actions.Options })}
                    >
                      <!-- owner & users with write access (collaborators) -->
                      {#each album.albumUsers.filter(({ role }) => role === AlbumUserRole.Editor || role === AlbumUserRole.Owner) as { user } (user.id)}
                        <UserAvatar {user} size="md" />
                      {/each}

                      <!-- display ellipsis if there are readonly users too -->
                      {#if albumHasViewers}
                        <IconButton
                          shape="round"
                          aria-label={$t('view_all_users')}
                          color="secondary"
                          size="medium"
                          icon={mdiDotsHorizontal}
                        />
                      {/if}

                      {#if album.hasSharedLink && isOwned}
                        <IconButton
                          aria-label={$t('shared_link_manage_links')}
                          color="secondary"
                          size="medium"
                          shape="round"
                          icon={mdiLink}
                        />
                      {/if}
                    </button>
                  {:else}
                    <span class="text-sm text-gray-500 dark:text-gray-400" data-testid="album-private">
                      {$t('album_private_only_you')}
                    </span>
                  {/if}

                  {#if isOwned}
                    <Button
                      color="primary"
                      variant="ghost"
                      size="small"
                      leadingIcon={mdiAccountPlusOutline}
                      onclick={(event: MouseEvent) => Actions.AddUsers.onAction({ event, action: Actions.AddUsers })}
                      data-testid="album-add-people">{$t('album_add_people')}</Button
                    >
                  {/if}
                </div>
              {/if}

              <AlbumDescription id={album.id} isEditor={isOwned} description={album.description} />
            </section>
          {/if}

          {#if album.assetCount === 0}
            <section id="empty-album" class="mt-50 flex place-content-center place-items-center">
              <div class="w-75">
                <p class="text-xs uppercase dark:text-immich-dark-fg">{$t('add_photos')}</p>
                <button
                  type="button"
                  onclick={() => (viewMode = AlbumPageViewMode.SELECT_ASSETS)}
                  class="mt-5 flex w-full place-items-center gap-6 rounded-2xl border bg-subtle p-8 text-immich-fg transition-all hover:bg-gray-100 hover:text-immich-primary dark:border-none dark:text-immich-dark-fg dark:hover:bg-gray-500/20 dark:hover:text-immich-dark-primary"
                >
                  <span class="text-primary">
                    <Icon icon={mdiPlus} size="24" />
                  </span>
                  <span class="text-lg">{$t('select_photos')}</span>
                </button>
              </div>
            </section>
          {/if}
        {/if}
      </Timeline>

      {#snippet overlay()}
        {#if showActivityStatus}
          <div class="absolute inset-e-0 bottom-0 z-2 me-12 mb-6">
            <ActivityStatus
              disabled={!album.isActivityEnabled}
              isLiked={activityManager.isLiked}
              numberOfComments={activityManager.commentCount}
              numberOfLikes={undefined}
              onFavorite={handleFavorite}
            />
          </div>
        {/if}
      {/snippet}
    </FilteredTimeline>

    {#if assetMultiSelectManager.selectionActive}
      <AssetSelectControlBar>
        {const Actions = $derived(getAssetBulkActions($t, album))}
        <CommandPaletteDefaultProvider name={$t('assets')} actions={Object.values(Actions)} />
        <ActionButton action={Actions.CreateSharedLink} />

        <SelectAllAssets
          {timelineManager}
          assetInteraction={assetMultiSelectManager}
          onSelectAll={filtered.onSelectAll}
        />

        <ActionButton action={Actions.AddToAlbum} />
        <!-- #763: no isAllUserOwned gate — a favorite is a per-user overlay row, so any asset the
             viewer can read is favoritable, including another member's in a shared space. -->
        <FavoriteAction removeFavorite={assetMultiSelectManager.isAllFavorite} onFavorite={filtered.onFavorite} />
        <ButtonContextMenu icon={mdiDotsVertical} title={$t('menu')} offset={{ x: 175, y: 25 }}>
          <DownloadAction menuItem filename={album.albumName} />
          {#if assetMultiSelectManager.isAllUserOwned}
            <RotateAction />
            <ChangeDate menuItem />
            <ChangeDescription menuItem />
            <ChangeLocation menuItem />
            <ArchiveAction menuItem unarchive={assetMultiSelectManager.isAllArchived} onArchive={filtered.onArchive} />
            <SetVisibilityAction menuItem onVisibilitySet={handleSetVisibility} />
            {#if !filtered.showSearchResults}<AlbumStackBulkActions />{/if}
          {:else if isOwned}
            <!-- Gallery fork (owner, 2026-12-26): an album OWNER may correct the description, taken
                 date and location of any photo in the album — the rest (rotate, archive, visibility,
                 stacks) stays the uploader's call. All selected ids are editable here. -->
            <ChangeDate menuItem editableSelectedAssetIds={assetMultiSelectManager.assets.map(({ id }) => id)} />
            <ChangeDescription menuItem editableSelectedAssetIds={assetMultiSelectManager.assets.map(({ id }) => id)} />
            <ChangeLocation menuItem editableSelectedAssetIds={assetMultiSelectManager.assets.map(({ id }) => id)} />
          {/if}
          {#if isOwned && assetMultiSelectManager.assets.length === 1}
            <MenuOption
              text={$t('set_as_album_cover')}
              icon={mdiImageOutline}
              onClick={() => updateThumbnailUsingCurrentSelection()}
            />
          {/if}

          {#if isEditor}
            <AlbumPeopleBulkOption {album} assetIds={assetMultiSelectManager.assets.map(({ id }) => id)} />
          {/if}
          <ActionMenuItem action={Actions.Tag} />
          <ActionMenuItem action={Actions.RemoveFromAlbum} />
          {#if assetMultiSelectManager.isAllUserOwned}
            <DeleteAssets menuItem onAssetDelete={handleRemoveAssets} onUndoDelete={handleUndoRemoveAssets} />
          {/if}
        </ButtonContextMenu>
      </AssetSelectControlBar>
    {:else}
      {#if viewMode === AlbumPageViewMode.VIEW}
        <ControlAppBar backIcon={mdiArrowLeft} onClose={() => goto(calendarReturnRoute ?? Route.albums())}>
          {#snippet trailing()}
            <ActionButton action={Cast} />

            {#if isEditor}
              <!-- Album people Phase D: the album "Add" menu — photos or videos from this device into
                   the album, or Write a note (the nav Add menu on the calendar page offers the same). -->
              <AlbumAddMenu {album} />
              <IconButton
                variant="ghost"
                shape="round"
                color="secondary"
                aria-label={$t('add_photos')}
                onclick={async () => {
                  timelineManager.suspendTransitions = true;
                  viewMode = AlbumPageViewMode.SELECT_ASSETS;
                  oldAt = { at: assetViewerManager.gridScrollTarget?.at };
                  await navigate(
                    { targetRoute: 'current', assetId: null, assetGridRouteSearchParams: { at: null } },
                    { replace: true },
                  );
                }}
                icon={mdiImagePlusOutline}
              />
            {/if}

            <ActionButton action={Actions.Share} />

            {#if config.map.enabled}
              <AlbumMap {album} filters={filtered.filters} />
            {/if}

            {#if album.assetCount > 0}
              <IconButton
                shape="round"
                variant="ghost"
                color="secondary"
                aria-label={$t('slideshow')}
                onclick={handleStartSlideshow}
                icon={mdiPresentationPlay}
              />
            {/if}
            <ActionButton action={Actions.Download} />

            {#if isOwned || album.albumUsers.length > 1}
              <ButtonContextMenu
                icon={mdiDotsVertical}
                title={$t('album_options')}
                color="secondary"
                offset={{ x: 175, y: 25 }}
              >
                {#if containsEditors}
                  <MenuOption
                    icon={showAlbumUsers ? mdiAccountEye : mdiAccountEyeOutline}
                    text={showAlbumUsers ? $t('hide_asset_owners') : $t('view_asset_owners')}
                    onClick={() => timelineManager.toggleShowAssetOwners()}
                  />
                {/if}
                <AlbumStackMenuOptions />
                <AlbumPeopleMenuOption {album} />
                <ActionMenuItem action={Actions.Options} />
                {#if isOwned && album.assetCount > 0}
                  <MenuOption
                    icon={mdiImageOutline}
                    text={$t('select_album_cover')}
                    onClick={() => (viewMode = AlbumPageViewMode.SELECT_THUMBNAIL)}
                  />
                {/if}
                {#if isOwned}
                  <!-- Gallery fork (owner, 2026-12-26): the album owner's "Deleted from this album" —
                       trashed photos still in the album, with Restore / Remove from album. -->
                  <MenuOption
                    icon={mdiTrashCanOutline}
                    text={$t('deleted_from_this_album')}
                    onClick={() => modalManager.show(AlbumDeletedPhotosModal, { album })}
                  />
                {/if}

                <LinkAlbumToSpaceMenuOption {album} onLinked={refreshAlbum} />
                <ActionMenuItem action={Actions.Delete} />
                <ActionMenuItem action={Actions.Leave} />
              </ButtonContextMenu>
            {/if}
          {/snippet}
        </ControlAppBar>
      {/if}

      {#if viewMode === AlbumPageViewMode.SELECT_ASSETS}
        <ControlAppBar onClose={handleCloseSelectAssets}>
          {#snippet leading()}
            <p class="text-lg dark:text-immich-dark-fg">
              {#if !timelineMultiSelectManager.selectionActive}
                {$t('add_to_album')}
              {:else}
                {$t('selected_count', { values: { count: timelineMultiSelectManager.assets.length } })}
              {/if}
            </p>
          {/snippet}

          {#snippet trailing()}
            <HeaderActionButton action={Upload} />
            <HeaderActionButton action={AddAssets} />
          {/snippet}
        </ControlAppBar>
      {/if}

      {#if viewMode === AlbumPageViewMode.SELECT_THUMBNAIL}
        <ControlAppBar onClose={() => (viewMode = AlbumPageViewMode.VIEW)}>
          {#snippet leading()}
            {$t('select_album_cover')}
          {/snippet}
        </ControlAppBar>
      {/if}
    {/if}
  </div>
  {#if album.albumUsers.length > 1 && album && assetViewerManager.isShowActivityPanel && authManager.authenticated && !assetViewerManager.isViewing}
    <div class="flex">
      <div
        transition:fly={{ duration: 150 }}
        id="activity-panel"
        class="z-2 w-90 overflow-y-auto transition-all md:w-115 dark:border-l dark:border-s-immich-dark-gray"
        translate="yes"
      >
        <ActivityViewer disabled={!album.isActivityEnabled} albumUsers={album.albumUsers} albumId={album.id} />
      </div>
    </div>
  {/if}
</div>

<style>
  ::placeholder {
    color: rgb(60, 60, 60);
    opacity: 0.6;
  }

  ::-ms-input-placeholder {
    /* Edge 12 -18 */
    color: white;
  }
</style>
