<script lang="ts">
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import AlbumPeopleModal from '#lib/gallery/album-people/AlbumPeopleModal.svelte';
  import AlbumCalendar from '#lib/gallery/calendar/AlbumCalendar.svelte';
  import { parseMonthParam } from '#lib/gallery/calendar/calendar-month.ts';
  import { getAlbumInfoQuery } from '#lib/queries/album.query.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { Route } from '#lib/route.ts';
  import { isAlbumOwner } from '#lib/services/album.service.ts';
  import { rememberLastAlbum } from '#lib/stores/last-album.ts';
  import { Link, modalManager } from '@immich/ui';
  import { createQuery } from '@tanstack/svelte-query';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { page } from '$app/state';
  import type { PageProps } from './$types';

  let { params }: PageProps = $props();

  const albumQuery = createQuery(
    () => getAlbumInfoQuery(params.albumId),
    () => queryClient,
  );
  const album = $derived(albumQuery.data);
  const initialMonth = $derived(parseMonthParam(page.url.searchParams.get('month')));

  onMount(() => {
    rememberLastAlbum(params.albumId);
  });
</script>

{#if album}
  <UserPageLayout title={album.albumName}>
    {#snippet buttons()}
      <div class="flex items-center gap-4">
        {#if isAlbumOwner(album)}
          <button
            type="button"
            class="text-sm font-medium hover:underline"
            onclick={() => modalManager.show(AlbumPeopleModal, { album })}
            data-testid="album-people-open">{$t('people')}</button
          >
        {/if}
        <Link href={Route.viewAlbum({ id: album.id })} underline={false} class="text-sm font-medium">
          {$t('photos')}
        </Link>
      </div>
    {/snippet}

    <div class="mx-auto w-full max-w-3xl pb-16" data-testid="album-calendar-page">
      <AlbumCalendar albumId={album.id} {initialMonth} />
    </div>
  </UserPageLayout>
{/if}
