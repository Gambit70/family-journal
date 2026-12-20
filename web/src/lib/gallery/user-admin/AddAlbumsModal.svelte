<script lang="ts">
  import {
    getAdminUserAlbumsQuery,
    invalidateAdminUserAlbums,
    setAdminUserAlbumRole,
  } from '#lib/gallery/user-admin/user-albums.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { AlbumUserRole, type AdminUserAlbumResponseDto } from '@immich/sdk';
  import { FormModal, ListButton, LoadingSpinner, Stack, Text } from '@immich/ui';
  import { createQuery } from '@tanstack/svelte-query';
  import { t } from 'svelte-i18n';
  import { SvelteSet } from 'svelte/reactivity';

  // Admin album access (2026-12-20): the "Add to album" picker on the admin user record. Lists the
  // albums the user has no access to; each picked album is granted with Editor (decision: default
  // role Editor — they can add memories, comment and love). The card then lets the admin change it.

  interface Props {
    userId: string;
    onClose: () => void;
  }

  let { userId, onClose }: Props = $props();

  const query = createQuery(
    () => getAdminUserAlbumsQuery(userId),
    () => queryClient,
  );
  const loading = $derived(query.isPending);
  const available = $derived((query.data ?? []).filter((album) => album.role === null));

  const selected = new SvelteSet<string>();
  let busy = $state(false);
  let failure = $state('');

  const toggle = (album: AdminUserAlbumResponseDto) => {
    if (selected.has(album.albumId)) {
      selected.delete(album.albumId);
    } else {
      selected.add(album.albumId);
    }
  };

  const onSubmit = async () => {
    const picked = available.filter((album) => selected.has(album.albumId));
    if (busy || picked.length === 0) {
      return;
    }
    busy = true;
    failure = '';
    try {
      for (const album of picked) {
        await setAdminUserAlbumRole(userId, album.albumId, AlbumUserRole.Editor);
      }
      await Promise.all(picked.map((album) => invalidateAdminUserAlbums(userId, album.albumId)));
      onClose();
    } catch (error) {
      failure = handleError(error, $t('admin_user_albums_failed'), { notify: false }) ?? $t('admin_user_albums_failed');
      busy = false;
    }
  };
</script>

<FormModal
  title={$t('admin_user_albums_pick')}
  submitText={$t('add')}
  cancelText={$t('back')}
  disabled={selected.size === 0 || busy}
  {onSubmit}
  {onClose}
>
  {#if loading}
    <div class="flex w-full place-content-center place-items-center">
      <LoadingSpinner />
    </div>
  {:else}
    <Stack>
      {#each available as album (album.albumId)}
        <ListButton selected={selected.has(album.albumId)} onclick={() => toggle(album)}>
          <div class="grow text-start">
            <Text fontWeight="medium">{album.albumName}</Text>
          </div>
        </ListButton>
      {:else}
        <Text class="py-6" data-testid="add-albums-none">{$t('admin_user_albums_all_added')}</Text>
      {/each}
      {#if failure}
        <Text size="small" class="text-danger" data-testid="add-albums-failure">{failure}</Text>
      {/if}
    </Stack>
  {/if}
</FormModal>
