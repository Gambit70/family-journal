<script lang="ts">
  import { clickOutside } from '#lib/actions/click-outside.ts';
  import OnEvents from '#lib/components/OnEvents.svelte';
  import Thumbhash from '#lib/components/Thumbhash.svelte';
  import {
    bucketMonthCounts,
    bucketYearCounts,
    buildMonthWeeks,
    currentMonth,
    latestBucketMonth,
    monthKey,
    monthShortName,
    monthTitle,
    shiftMonth,
    todayKey,
    weekdayLabels,
    type CalendarCell,
    type CalendarMonth,
  } from '#lib/gallery/calendar/calendar-month.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { Route } from '#lib/route.ts';
  import { lang } from '#lib/stores/preferences.store.ts';
  import { getAssetMediaUrl } from '#lib/utils.ts';
  import {
    AssetMediaSize,
    TimeBucketSize,
    getTimeBucket,
    getTimeBucketCovers,
    getTimeBuckets,
    type TimeBucketCoverResponseDto,
  } from '@immich/sdk';
  import { Icon, IconButton, LoadingSpinner, Text } from '@immich/ui';
  import { mdiChevronDown, mdiChevronLeft, mdiChevronRight, mdiNoteTextOutline } from '@mdi/js';
  import { createQuery } from '@tanstack/svelte-query';
  import { t } from 'svelte-i18n';
  import { goto } from '$app/navigation';

  interface Props {
    albumId: string;
    /** `?month=YYYY-MM` from the URL, or null when it was not given. */
    initialMonth?: CalendarMonth | null;
  }

  let { albumId, initialMonth = null }: Props = $props();

  const locale = $derived($lang);

  const bucketsQuery = createQuery(
    () => ({
      queryKey: ['album', albumId, 'calendar', 'buckets'],
      queryFn: ({ signal }) =>
        getTimeBuckets({ ...authManager.params, albumId, bucketSize: TimeBucketSize.Day }, { signal }),
    }),
    () => queryClient,
  );

  const buckets = $derived(bucketsQuery.data ?? []);
  const countByDay = $derived(
    Object.fromEntries(buckets.map((bucket) => [bucket.timeBucket, bucket.count])) as Record<string, number>,
  );

  const latestMonth = $derived(latestBucketMonth(buckets.map((bucket) => bucket.timeBucket)) ?? currentMonth());

  // null follows the album: it opens on the newest month that holds memories, until the arrows move it.
  let navigated = $state<CalendarMonth | null>(null);
  const month = $derived(navigated ?? initialMonth ?? latestMonth);

  const years = $derived(bucketYearCounts(buckets));

  // The month picker: closed, and which year its month grid shows (null follows the month on screen).
  let pickerOpen = $state(false);
  let pickerYear = $state<number | null>(null);
  const pickerShownYear = $derived(pickerYear ?? month.year);
  const pickerMonths = $derived(bucketMonthCounts(buckets, pickerShownYear));

  const weeks = $derived(buildMonthWeeks(month));
  const columns = $derived(weekdayLabels(locale));
  const title = $derived(monthTitle(month, locale));
  const monthDays = $derived(weeks.flat().filter((cell): cell is CalendarCell => cell !== null));
  const busyDays = $derived(monthDays.map((cell) => cell.key).filter((key) => (countByDay[key] ?? 0) > 0));

  const coversQuery = createQuery(
    () => ({
      queryKey: ['album', albumId, 'calendar', 'covers', monthKey(month)],
      enabled: busyDays.length > 0,
      queryFn: ({ signal }) =>
        getTimeBucketCovers(
          { ...authManager.params, albumId, bucketSize: TimeBucketSize.Day, timeBuckets: busyDays },
          { signal },
        ),
    }),
    () => queryClient,
  );

  const coverByDay = $derived(
    Object.fromEntries((coversQuery.data ?? []).map((cover) => [cover.timeBucket, cover])) as Record<
      string,
      TimeBucketCoverResponseDto
    >,
  );

  const today = todayKey();

  const stepMonth = (delta: number) => {
    navigated = shiftMonth(month, delta);
  };

  const togglePicker = () => {
    pickerYear = month.year;
    pickerOpen = !pickerOpen;
  };

  const pickMonth = (monthOfYear: number) => {
    navigated = { year: pickerShownYear, month: monthOfYear };
    pickerOpen = false;
  };

  const goLatest = () => {
    navigated = latestMonth;
    pickerOpen = false;
  };

  // Gallery (owner, 2026-12-24): a delete in the viewer is only sent AFTER the viewer has left for this
  // calendar (see albumDeleteDestination), so the buckets and covers fetched while navigating can still
  // show the deleted photo and the day keeps its count. Refresh when the delete lands (websocket event)
  // instead of leaving it there until a manual page reload.
  const refreshDays = () => {
    void queryClient.invalidateQueries({ queryKey: ['album', albumId, 'calendar'] });
  };

  // A one-memory day needs no day list: it opens its memory's viewer directly. The cover normally
  // carries that memory's id, but covers are a second request — Phase E: ask the day's own bucket
  // for its single memory instead of waiting for the covers, so a tap right after an upload still
  // opens the memory rather than the day list.
  const singleMemoryOfDay = async (key: string): Promise<string | undefined> => {
    try {
      const bucket = await getTimeBucket({
        ...authManager.params,
        albumId,
        bucketSize: TimeBucketSize.Day,
        timeBucket: key,
      });
      return bucket.id.length === 1 ? bucket.id[0] : undefined;
    } catch {
      return undefined;
    }
  };

  const openDay = async (key: string) => {
    // The `month` half of the day key marks the day view as calendar-origin: closing a viewer returns
    // to that month rather than the day list.
    const month = key.slice(0, 7);
    if ((countByDay[key] ?? 0) === 1) {
      const assetId = coverByDay[key]?.representativeAssetId ?? (await singleMemoryOfDay(key));
      if (assetId) {
        await goto(Route.albumDayAsset({ id: albumId, day: key, assetId, month }));
        return;
      }
    }
    await goto(Route.albumDay({ id: albumId, day: key, month }));
  };
</script>

{#snippet dayCell(cell: CalendarCell)}
  {@const count = countByDay[cell.key] ?? 0}
  {@const cover = coverByDay[cell.key]}
  {@const hasMemories = count > 0}
  <button
    type="button"
    class="relative aspect-square overflow-hidden rounded-md bg-gray-100 text-left transition focus-visible:ring-2 focus-visible:ring-immich-primary focus-visible:outline-none dark:bg-gray-800 {hasMemories
      ? 'hover:brightness-105'
      : 'cursor-default opacity-50'} {cell.key === today
      ? 'outline-2 outline-offset-1 outline-dark dark:outline-light'
      : ''}"
    data-testid="album-calendar-day-{cell.key}"
    data-has-memories={hasMemories ? 'true' : undefined}
    aria-label={$t('album_calendar_day_label', { values: { date: cell.key, count } })}
    disabled={!hasMemories}
    onclick={() => void openDay(cell.key)}
  >
    {#if cover?.representativeAssetId}
      {#if cover.representativeIsNote}
        <!-- Gallery-fork: a note is text alone — a note-only day shows a note marker instead of a thumbnail. -->
        <div
          class="absolute inset-0 flex items-center justify-center bg-amber-50 text-gray-900 dark:bg-neutral-800 dark:text-neutral-100"
          data-testid="album-calendar-note-{cell.key}"
        >
          <Icon icon={mdiNoteTextOutline} size="20" class="opacity-60" />
        </div>
      {:else}
        {#if cover.representativeThumbhash}
          <Thumbhash
            base64ThumbHash={cover.representativeThumbhash}
            class="absolute inset-0 size-full object-cover"
            fadeOut
          />
        {/if}
        <img
          src={getAssetMediaUrl({
            id: cover.representativeAssetId,
            size: AssetMediaSize.Thumbnail,
            cacheKey: cover.representativeThumbhash ?? undefined,
          })}
          alt=""
          draggable="false"
          class="absolute inset-0 size-full object-cover"
        />
      {/if}
    {/if}

    <span
      class="absolute top-1 left-1 rounded bg-black/55 px-1 text-[11px] leading-tight font-medium text-white tabular-nums"
    >
      {cell.day}
    </span>

    {#if count > 0}
      <span
        class="absolute right-1 bottom-1 rounded-full bg-white/90 px-1.5 text-[11px] leading-tight font-medium text-gray-900 tabular-nums"
      >
        {count}
      </span>
    {/if}
  </button>
{/snippet}

<OnEvents onAssetsDelete={refreshDays} />

{#if bucketsQuery.isPending}
  <div class="grid place-items-center py-16" data-testid="album-calendar-loading">
    <LoadingSpinner />
  </div>
{:else}
  <div
    class="relative"
    use:clickOutside={{ onOutclick: () => (pickerOpen = false), onEscape: () => (pickerOpen = false) }}
  >
    <div class="mb-4 flex items-center gap-1" data-testid="album-calendar-header">
      <IconButton
        icon={mdiChevronLeft}
        shape="round"
        variant="ghost"
        color="secondary"
        size="small"
        aria-label={$t('album_calendar_previous_month')}
        data-testid="album-calendar-prev"
        onclick={() => stepMonth(-1)}
      />
      <button
        type="button"
        class="flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 transition hover:bg-subtle"
        aria-haspopup="true"
        aria-expanded={pickerOpen}
        data-testid="album-calendar-title"
        onclick={togglePicker}
      >
        <Text fontWeight="semi-bold">{title}</Text>
        <Icon icon={mdiChevronDown} size="18" />
      </button>
      <IconButton
        icon={mdiChevronRight}
        shape="round"
        variant="ghost"
        color="secondary"
        size="small"
        aria-label={$t('album_calendar_next_month')}
        data-testid="album-calendar-next"
        onclick={() => stepMonth(1)}
      />
    </div>

    {#if pickerOpen}
      <div
        class="absolute inset-x-0 top-full z-20 mt-1 rounded-lg border border-gray-200 bg-light p-3 shadow-lg dark:border-gray-700"
        data-testid="album-calendar-picker"
      >
        <div class="mb-3 flex flex-wrap gap-1">
          {#each years as { year } (year)}
            <button
              type="button"
              class="rounded-md px-2 py-1 text-sm font-medium tabular-nums transition hover:bg-subtle {year ===
              pickerShownYear
                ? 'bg-immich-primary/15 text-immich-primary dark:text-immich-dark-primary'
                : ''}"
              aria-pressed={year === pickerShownYear}
              data-testid="album-calendar-picker-year-{year}"
              onclick={() => (pickerYear = year)}
            >
              {year}
            </button>
          {/each}
        </div>

        <div class="grid grid-cols-4 gap-1">
          {#each pickerMonths as { month: monthOfYear, count } (monthOfYear)}
            <button
              type="button"
              class="rounded-md px-2 py-1.5 text-sm transition {count > 0
                ? 'hover:bg-subtle'
                : 'cursor-default opacity-40'} {monthOfYear === month.month && pickerShownYear === month.year
                ? 'bg-immich-primary/15 font-semibold text-immich-primary dark:text-immich-dark-primary'
                : ''}"
              disabled={count === 0}
              data-testid="album-calendar-picker-month-{monthOfYear}"
              onclick={() => pickMonth(monthOfYear)}
            >
              {monthShortName(monthOfYear, locale)}
            </button>
          {/each}
        </div>

        <div class="mt-3 border-t border-gray-200 pt-2 dark:border-gray-700">
          <button
            type="button"
            class="w-full rounded-md px-2 py-1 text-start text-sm text-primary hover:bg-subtle"
            data-testid="album-calendar-latest"
            onclick={goLatest}
          >
            {$t('album_calendar_latest')} — {monthTitle(latestMonth, locale)}
          </button>
        </div>
      </div>
    {/if}
  </div>

  {#if buckets.length === 0}
    <Text size="small" color="muted" class="mb-3" data-testid="album-calendar-empty">
      {$t('album_calendar_empty')}
    </Text>
  {/if}

  <div class="grid grid-cols-7 gap-1" data-testid="album-calendar">
    {#each columns as column, index (index)}
      <div class="pb-1 text-center text-xs font-medium text-muted">{column}</div>
    {/each}
    {#each weeks as week, weekIndex (weekIndex)}
      {#each week as cell, cellIndex (cellIndex)}
        {#if cell}
          {@render dayCell(cell)}
        {:else}
          <div class="aspect-square rounded-md bg-gray-100/60 dark:bg-gray-800/40" aria-hidden="true"></div>
        {/if}
      {/each}
    {/each}
  </div>
{/if}
