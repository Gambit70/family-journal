<script lang="ts">
  import { executeMutation } from '#lib/queries/client.ts';
  import { deleteUserAdminMutation } from '#lib/queries/user-admin.query.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { type UserAdminResponseDto } from '@immich/sdk';
  import { ConfirmModal, Text } from '@immich/ui';
  import { mdiAccountCancelOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  // Deactivate instead of delete (2026-12-19): the fork's admin action. The account can no longer sign
  // in (the server sets its soft-delete state, which stops login and open sessions), but its memories
  // keep their author credit, stay in their albums, and the albums stay put. Restore reactivates.
  // The server refuses while the account is the only owner of an album — its message shows here.
  interface Props {
    user: UserAdminResponseDto;
    onClose: () => void;
  }

  let { user, onClose }: Props = $props();

  let busy = $state(false);
  let failure = $state('');

  const handleClose = async (confirmed?: boolean) => {
    if (!confirmed) {
      onClose();
      return;
    }
    if (busy) {
      return;
    }
    busy = true;
    failure = '';
    await executeMutation(deleteUserAdminMutation, [{ id: user.id, userAdminDeleteDto: { force: false } }], {
      onSuccess: onClose,
      onError: (error) => {
        busy = false;
        failure = handleError(error, $t('user_deactivate_failed'), { notify: false }) ?? $t('user_deactivate_failed');
      },
    });
  };
</script>

<ConfirmModal
  icon={mdiAccountCancelOutline}
  title={$t('deactivate_user')}
  confirmText={$t('deactivate')}
  onClose={handleClose}
  disabled={busy}
>
  {#snippet prompt()}
    <div class="flex flex-col gap-3">
      <Text>{$t('user_deactivate_description', { values: { user: user.name } })}</Text>
      {#if failure}
        <Text size="small" class="text-danger" data-testid="user-deactivate-failure">{failure}</Text>
      {/if}
    </div>
  {/snippet}
</ConfirmModal>
