<script lang="ts">
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { getAssetMediaUrl } from '#lib/utils.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import {
    AssetMediaSize,
    TimeBucketSize,
    getTimeBucket,
    getTimeBuckets,
    removeAssetFromAlbum,
    restoreAssets,
    type AlbumResponseDto,
    type TimeBucketAssetResponseDto,
  } from '@immich/sdk';
  import { Button, HStack, Icon, LoadingSpinner, Modal, ModalBody, Stack, Text } from '@immich/ui';
  import { mdiImageRemoveOutline, mdiRestore } from '@mdi/js';
  import { t } from 'svelte-i18n';

  type Props = {
    album: AlbumResponseDto;
    onClose: () => void;
  };

  let { album, onClose }: Props = $props();

  type DeletedRow = {
    id: string;
    ownerId: string;
    thumbhash: string | null;
    takenAt: string;
  };

  // Gallery fork (owner, 2026-12-26): the album OWNER's "Deleted from this album" list â€” the trash of
  // this album and nothing else, whoever uploaded it. Server: an album-scoped isTrashed timeline
  // browse is allowed only for the album's owner, and restore / remove-from-album accept the owner.
  const BUCKET_SIZE = TimeBucketSize.Month;

  let rows = $state<DeletedRow[]>([]);
  let loading = $state(true);
  let busy = $state(false);

  const toRows = (page: TimeBucketAssetResponseDto): DeletedRow[] =>
    page.id.map((id, index) => ({
      id,
      ownerId: page.ownerId[index],
      thumbhash: page.thumbhash[index] ?? null,
      takenAt: page.fileCreatedAt[index],
    }));

  const load = async () => {
    loading = true;
    try {
      const buckets = await getTimeBuckets({
        ...authManager.params,
        albumId: album.id,
        isTrashed: true,
        bucketSize: BUCKET_SIZE,
      });
      const pages = await Promise.all(
        buckets.map((bucket) =>
          getTimeBucket({
            ...authManager.params,
            albumId: album.id,
            isTrashed: true,
            bucketSize: BUCKET_SIZE,
            timeBucket: bucket.timeBucket,
          }),
        ),
      );
      // buckets come newest-first from the server; keep their order.
      rows = pages.flatMap((page) => toRows(page));
    } catch (error) {
      handleError(error, $t('errors.unable_to_load_albums'));
    } finally {
      loading = false;
    }
  };

  $effect(() => {
    void load();
  });

  const ownerName = (ownerId: string) => album.albumUsers.find(({ user }) => user.id === ownerId)?.user.name ?? ownerId;

  const restore = async (row: DeletedRow) => {
    busy = true;
    try {
      await restoreAssets({ bulkIdsDto: { ids: [row.id] } });
      rows = rows.filter(({ id }) => id !== row.id);
    } catch (error) {
      handleError(error, $t('errors.unable_to_delete_asset'));
    } finally {
      busy = false;
    }
  };

  const removeFromAlbum = async (row: DeletedRow) => {
    busy = true;
    try {
      await removeAssetFromAlbum({ id: album.id, bulkIdsDto: { ids: [row.id] } });
      rows = rows.filter(({ id }) => id !== row.id);
    } catch (error) {
      handleError(error, $t('errors.unable_to_delete_asset'));
    } finally {
      busy = false;
    }
  };
</script>

<Modal title={$t('deleted_from_this_album')} {onClose} size="small">
  <ModalBody>
    {#if loading}
      <div class="flex justify-center py-8">
        <LoadingSpinner />
      </div>
    {:else if rows.length === 0}
      <Text size="small" color="muted">{$t('deleted_from_this_album_empty')}</Text>
    {:else}
      <Stack gap={2}>
        {#each rows as row (row.id)}
          <HStack fullWidth class="items-center justify-between gap-3 rounded-lg p-2">
            <HStack class="min-w-0 items-center gap-3">
              <img
                src={getAssetMediaUrl({
                  id: row.id,
                  size: AssetMediaSize.Thumbnail,
                  cacheKey: row.thumbhash ?? undefined,
                })}
                alt=""
                class="size-14 shrink-0 rounded-sm object-cover"
              />
              <div class="min-w-0">
                <Text size="small">{ownerName(row.ownerId)}</Text>
                <Text size="small" color="muted">{row.takenAt.slice(0, 10)}</Text>
              </div>
            </HStack>
            <HStack class="shrink-0 gap-1">
              <Button size="small" variant="ghost" color="primary" disabled={busy} onclick={() => restore(row)}>
                <Icon icon={mdiRestore} size="16" />
                {$t('restore')}
              </Button>
              <Button
                size="small"
                variant="ghost"
                color="secondary"
                disabled={busy}
                onclick={() => removeFromAlbum(row)}
              >
                <Icon icon={mdiImageRemoveOutline} size="16" />
                {$t('remove_from_album')}
              </Button>
            </HStack>
          </HStack>
        {/each}
      </Stack>
    {/if}
  </ModalBody>
</Modal>
