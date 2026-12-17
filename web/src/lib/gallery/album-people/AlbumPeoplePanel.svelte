<script lang="ts">
  import TagPeopleModal from '#lib/gallery/album-people/TagPeopleModal.svelte';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { isAlbumEditor } from '#lib/services/album.service.ts';
  import type { AlbumResponseDto, AssetResponseDto } from '@immich/sdk';
  import { Button, Text, modalManager } from '@immich/ui';
  import { mdiTagPlusOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  // Detail-panel section for album people (album-people-plan-2026-12-16): the names tagged on this
  // memory, and — when viewing inside an album the caller may edit — the "Tag people" entry. Distinct
  // from Immich's face-based `people` section; the chips read `asset.taggedPeople`.
  interface Props {
    asset: AssetResponseDto;
    album?: AlbumResponseDto | null;
    canEdit?: boolean;
  }

  let { asset, album = null, canEdit = false }: Props = $props();

  const tagged = $derived(asset.taggedPeople ?? []);
  // Tagging is open to anyone who can add to the album (owner/editor, or a space editor the server
  // admits through `canEdit`) — not only the asset's owner. No album context, no tagging.
  const canTag = $derived(
    !!album && !authManager.isSharedLink && (canEdit || (authManager.authenticated && isAlbumEditor(album))),
  );

  const open = () => {
    if (!album) {
      return;
    }
    void modalManager.show(TagPeopleModal, {
      album,
      assetIds: [asset.id],
      initialPersonIds: tagged.map((person) => person.id),
    });
  };
</script>

{#if tagged.length > 0 || canTag}
  <section class="mt-4 px-4" data-testid="album-people-section">
    <div class="flex h-10 w-full items-center justify-between text-sm">
      <Text color="muted">{$t('album_people_section')}</Text>
      {#if canTag}
        <!-- A labelled button: the info pane also carries Immich's face "Tag People" plus one section
             above (the face editor, empty with ML off) — this text says which picker it opens. -->
        <Button
          leadingIcon={mdiTagPlusOutline}
          color="secondary"
          variant="ghost"
          size="small"
          onclick={open}
          data-testid="album-people-tag-button">{$t('album_people_tag')}</Button
        >
      {/if}
    </div>
    {#if tagged.length > 0}
      <div class="flex flex-wrap gap-1 pt-2">
        {#each tagged as person (person.id)}
          <span
            class="rounded-full bg-subtle px-3 py-1 text-xs font-medium dark:bg-gray-500/20"
            data-testid="album-people-chip">{person.name}</span
          >
        {/each}
      </div>
    {/if}
  </section>
{/if}
