<script lang="ts">
  import Thumbhash from '#lib/components/Thumbhash.svelte';
  import {
    buildMonthWeeks,
    currentMonth,
    latestBucketMonth,
    monthKey,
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
    getTimeBucketCovers,
    getTimeBuckets,
    type TimeBucketCoverResponseDto,
  } from '@immich/sdk';
  import { IconButton, LoadingSpinner, Text } from '@immich/ui';
  import { mdiChevronLeft, mdiChevronRight } from '@mdi/js';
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

  // null follows the album: it opens on the newest month that holds memories, until the arrows move it.
  let navigated = $state<CalendarMonth | null>(null);
  const month = $derived(
    navigated ?? initialMonth ?? latestBucketMonth(buckets.map((bucket) => bucket.timeBucket)) ?? currentMonth(),
  );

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

  const openDay = (key: string) => {
    void goto(Route.albumDay({ id: albumId, day: key }));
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
    onclick={() => openDay(cell.key)}
  >
    {#if cover?.representativeAssetId}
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

{#if bucketsQuery.isPending}
  <div class="grid place-items-center py-16" data-testid="album-calendar-loading">
    <LoadingSpinner />
  </div>
{:else}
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
    <Text fontWeight="semi-bold" class="flex-1 text-center" data-testid="album-calendar-title">{title}</Text>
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
