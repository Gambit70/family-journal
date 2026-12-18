<script lang="ts">
  import { openNoteComposer, uploadPhotosToAlbum } from '#lib/gallery/album-add/album-add.ts';
  import { getAlbumInfoQuery } from '#lib/queries/album.query.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { isAlbumEditor } from '#lib/services/album.service.ts';
  import { Button, IconButton, menuManager, type ActionItem } from '@immich/ui';
  import { mdiNoteTextOutline, mdiPlus, mdiTrayArrowUp } from '@mdi/js';
  import { createQuery } from '@tanstack/svelte-query';
  import { t } from 'svelte-i18n';

  // The nav bar's album "Add" menu (album-people-plan-2026-12-16, Phase D): replaces the old
  // library-only Upload button on album pages (UserPageLayout renders it through NavigationBar's
  // `upload` snippet). Editors only — a viewer has nothing to add. The album comes from the same
  // query the album pages already cache, so it costs no extra request; until it resolves, nothing
  // is rendered (the album pages have it cached, so in practice it is there immediately).
  interface Props {
    albumId: string;
  }

  let { albumId }: Props = $props();

  const query = createQuery(
    () => getAlbumInfoQuery(albumId),
    () => queryClient,
  );
  const album = $derived(query.data);
  const canAdd = $derived(!!album && isAlbumEditor(album));

  const items = $derived<ActionItem[]>(
    album
      ? [
          {
            title: $t('album_add_photos_or_videos'),
            icon: mdiTrayArrowUp,
            onAction: () => void uploadPhotosToAlbum(album),
          },
          {
            title: $t('album_add_write_note'),
            icon: mdiNoteTextOutline,
            onAction: () => openNoteComposer(album),
          },
        ]
      : [],
  );

  const openMenu = (event: MouseEvent) => {
    if (items.length === 0) {
      return;
    }
    void menuManager.show({
      target: event.currentTarget as HTMLElement,
      position: 'top-right',
      items,
    });
  };
</script>

{#if canAdd}
  <Button
    leadingIcon={mdiPlus}
    onclick={openMenu}
    class="hidden lg:flex"
    variant="ghost"
    size="medium"
    color="secondary"
    data-testid="album-add-button">{$t('add')}</Button
  >
  <IconButton
    color="secondary"
    shape="round"
    variant="ghost"
    size="medium"
    onclick={openMenu}
    title={$t('add')}
    aria-label={$t('add')}
    icon={mdiPlus}
    class="lg:hidden"
    data-testid="album-add-button-small"
  />
{/if}
