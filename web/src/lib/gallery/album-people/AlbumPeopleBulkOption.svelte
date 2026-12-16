<script lang="ts">
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import TagPeopleModal from '#lib/gallery/album-people/TagPeopleModal.svelte';
  import type { AlbumResponseDto } from '@immich/sdk';
  import { modalManager } from '@immich/ui';
  import { mdiTagMultipleOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  // Selection-bar entry for tagging album people on the selected memories (album-people-plan-2026-12-16).
  interface Props {
    album: AlbumResponseDto;
    assetIds: string[];
  }

  let { album, assetIds }: Props = $props();
</script>

<MenuOption
  icon={mdiTagMultipleOutline}
  text={$t('album_people_tag')}
  onClick={() => modalManager.show(TagPeopleModal, { album, assetIds })}
/>
