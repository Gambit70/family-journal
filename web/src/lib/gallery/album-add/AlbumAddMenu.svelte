<script lang="ts">
  import { openNoteComposer, uploadPhotosToAlbum } from '#lib/gallery/album-add/album-add.ts';
  import type { AlbumResponseDto } from '@immich/sdk';
  import { ContextMenuButton, type ActionItem } from '@immich/ui';
  import { mdiNoteTextOutline, mdiPlus, mdiTrayArrowUp } from '@mdi/js';
  import { t } from 'svelte-i18n';

  // The album timeline's "Add" menu (album-people-plan-2026-12-16, Phase D). The album timeline page
  // has no nav bar (it renders its own ControlAppBar), so the same two entries the calendar page's
  // nav Add menu offers live here: photos or videos into this album, and Write a note.
  interface Props {
    album: AlbumResponseDto;
  }

  let { album }: Props = $props();

  const items = $derived<ActionItem[]>([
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
  ]);
</script>

<ContextMenuButton
  icon={mdiPlus}
  color="secondary"
  position="top-right"
  aria-label={$t('add')}
  {items}
  data-testid="album-add-menu"
/>
