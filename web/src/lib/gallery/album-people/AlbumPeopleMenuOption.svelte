<script lang="ts">
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import AlbumPeopleModal from '#lib/gallery/album-people/AlbumPeopleModal.svelte';
  import { isAlbumOwner } from '#lib/services/album.service.ts';
  import type { AlbumResponseDto } from '@immich/sdk';
  import { modalManager } from '@immich/ui';
  import { mdiAccountMultipleOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  // Album people (album-people-plan-2026-12-16): the album options menu entry for the per-album
  // people list. Owners only — the list is managed like the rest of the album (decision 3).
  interface Props {
    album: AlbumResponseDto;
  }

  let { album }: Props = $props();
</script>

{#if isAlbumOwner(album)}
  <MenuOption
    icon={mdiAccountMultipleOutline}
    text={$t('album_people_manage')}
    onClick={() => modalManager.show(AlbumPeopleModal, { album })}
  />
{/if}
