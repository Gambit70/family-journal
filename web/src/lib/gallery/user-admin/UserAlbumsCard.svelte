<script lang="ts">
  import AdminCard from '#lib/components/AdminCard.svelte';
  import AddAlbumsModal from '#lib/gallery/user-admin/AddAlbumsModal.svelte';
  import {
    getAdminUserAlbumsQuery,
    invalidateAdminUserAlbums,
    removeAdminUserAlbumAccess,
    setAdminUserAlbumRole,
  } from '#lib/gallery/user-admin/user-albums.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { AlbumUserRole, type AdminUserAlbumResponseDto } from '@immich/sdk';
  import { Field, Select, Stack, Text, modalManager, type ActionItem, type SelectOption } from '@immich/ui';
  import { mdiAlbum, mdiPlus } from '@mdi/js';
  import { createQuery } from '@tanstack/svelte-query';
  import { t } from 'svelte-i18n';

  // Admin album access (2026-12-20): the album card on the admin user record. Shows the albums this
  // user can open, and lets the admin add the user to another album (picked in AddAlbumsModal, as
  // Editor), change their role — Owner included, several owners per album — or remove the access.
  // These are the same album_user rows the album's own Options dialog edits.

  interface Props {
    userId: string;
  }

  let { userId }: Props = $props();

  const query = createQuery(
    () => getAdminUserAlbumsQuery(userId),
    () => queryClient,
  );
  const albums = $derived(query.data ?? []);
  const granted = $derived(albums.filter((album) => album.role !== null));

  let busy = $state(false);
  let failure = $state('');

  const roleOptions = [
    { label: $t('role_editor'), value: AlbumUserRole.Editor },
    { label: $t('role_viewer'), value: AlbumUserRole.Viewer },
    { label: $t('owner'), value: AlbumUserRole.Owner },
    { label: $t('remove_user'), value: 'none' },
  ] as SelectOption<AlbumUserRole | 'none'>[];

  const addAction: ActionItem = {
    title: $t('add_to_album'),
    icon: mdiPlus,
    color: 'primary',
    onAction: () => {
      failure = '';
      void modalManager.show(AddAlbumsModal, { userId });
    },
  };

  const handleRoleSelect = async (album: AdminUserAlbumResponseDto, value: AlbumUserRole | 'none') => {
    if (busy) {
      return;
    }
    busy = true;
    failure = '';
    try {
      if (value === 'none') {
        await removeAdminUserAlbumAccess(userId, album.albumId);
      } else {
        await setAdminUserAlbumRole(userId, album.albumId, value);
      }
      await invalidateAdminUserAlbums(userId, album.albumId);
    } catch (error) {
      // The server's own words (e.g. "Cannot remove the last album owner") show here.
      failure = handleError(error, $t('admin_user_albums_failed'), { notify: false }) ?? $t('admin_user_albums_failed');
    } finally {
      busy = false;
    }
  };
</script>

<AdminCard icon={mdiAlbum} title={$t('albums')} headerAction={addAction}>
  <Stack gap={3}>
    {#if granted.length === 0}
      <Text size="small" color="muted" data-testid="user-albums-empty">{$t('admin_user_albums_empty')}</Text>
    {:else}
      <div class="flex flex-col gap-2" data-testid="user-albums-list">
        {#each granted as album (album.albumId)}
          <div class="flex items-center justify-between gap-2" data-testid="user-albums-row">
            <span class="truncate" data-testid="user-albums-name">{album.albumName}</span>
            <Field class="w-32" disabled={busy}>
              <Select
                value={album.role ?? AlbumUserRole.Editor}
                options={roleOptions}
                onChange={(value) => handleRoleSelect(album, value)}
              />
            </Field>
          </div>
        {/each}
      </div>
    {/if}
    {#if failure}
      <Text size="small" class="text-danger" data-testid="user-albums-failure">{failure}</Text>
    {/if}
  </Stack>
</AdminCard>
