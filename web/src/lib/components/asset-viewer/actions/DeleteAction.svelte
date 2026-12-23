<script lang="ts">
  import { shortcuts } from '#lib/actions/shortcut.ts';
  import { AssetAction } from '#lib/constants.ts';
  import { featureFlagsManager } from '#lib/managers/feature-flags-manager.svelte.ts';
  import AssetDeleteConfirmModal from '#lib/modals/AssetDeleteConfirmModal.svelte';
  import { showDeleteModal } from '#lib/stores/preferences.store.ts';
  import { deleteAssets as deleteAssetsUtil, type OnUndoDelete } from '#lib/utils/actions.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import { deleteAssets, type AssetResponseDto } from '@immich/sdk';
  import { IconButton, modalManager, toastManager } from '@immich/ui';
  import { mdiDeleteForeverOutline, mdiDeleteOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import type { OnAction, PreAction } from './action';

  interface Props {
    asset: AssetResponseDto;
    onAction: OnAction;
    preAction: PreAction;
    onUndoDelete?: OnUndoDelete;
  }

  let { asset, onAction, preAction, onUndoDelete = undefined }: Props = $props();

  const forceDefault = $derived(asset.isTrashed || !featureFlagsManager.value.trash);

  // Gallery (owner, 2026-12-24): the viewer leaves the photo BEFORE the delete is sent — in an album
  // that is the day's grid (if the day has other photos) or the album, see
  // TimelineAssetViewer.handlePreAction. Waiting for it means the page never has to render a photo that
  // is already deleted. A pre-action that fails (the navigation could not run) is only logged: the
  // delete the owner confirmed still goes ahead.
  const leaveFirst = async (pre: () => void | Promise<void>) => {
    try {
      await pre();
    } catch (error) {
      console.warn('Could not leave the photo before deleting it:', error);
    }
  };

  const trashOrDelete = async (forceRequest?: boolean) => {
    const timelineAsset = toTimelineAsset(asset);
    const force = forceDefault || forceRequest;

    if (force) {
      if ($showDeleteModal) {
        const confirmed = await modalManager.show(AssetDeleteConfirmModal, { size: 1 });
        if (!confirmed) {
          return;
        }
      }

      try {
        await leaveFirst(() => preAction({ type: AssetAction.DELETE, asset: timelineAsset }));
        await deleteAssets({ assetBulkDeleteDto: { ids: [asset.id], force: true } });
        onAction({ type: AssetAction.DELETE, asset: timelineAsset });
        toastManager.primary($t('permanently_deleted_asset'));
      } catch (error) {
        handleError(error, $t('errors.unable_to_delete_asset'));
      }

      return;
    }

    await leaveFirst(() => preAction({ type: AssetAction.TRASH, asset: timelineAsset }));
    await deleteAssetsUtil(
      false,
      () => onAction({ type: AssetAction.TRASH, asset: timelineAsset }),
      [timelineAsset],
      onUndoDelete,
    );
  };
</script>

<svelte:document
  use:shortcuts={[
    { shortcut: { key: 'Delete' }, onShortcut: () => trashOrDelete() },
    { shortcut: { key: 'Delete', shift: true }, onShortcut: () => trashOrDelete(true) },
  ]}
/>

<IconButton
  color="secondary"
  shape="round"
  variant="ghost"
  icon={forceDefault ? mdiDeleteForeverOutline : mdiDeleteOutline}
  aria-label={forceDefault ? $t('permanently_delete') : $t('delete')}
  onclick={() => trashOrDelete()}
/>
