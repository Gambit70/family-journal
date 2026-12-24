<script lang="ts">
  import { type UserAdminResponseDto } from '@immich/sdk';
  import { ConfirmModal, Text } from '@immich/ui';
  import { mdiDeleteRestore } from '@mdi/js';
  import { t } from 'svelte-i18n';

  // Gallery (owner, 2026-12-24): creating a user with the email of a DEACTIVATED account — the account keeps
  // its address (user.email is unique), so the create failed on the database constraint. Ask instead:
  // Reactivate restores that account and applies the details typed on the create form.
  interface Props {
    user: UserAdminResponseDto;
    onClose: (confirmed: boolean) => void;
  }

  let { user, onClose }: Props = $props();
</script>

<ConfirmModal
  icon={mdiDeleteRestore}
  title={$t('admin_user_reactivate_title')}
  confirmText={$t('admin_user_reactivate_confirm')}
  confirmColor="primary"
  size="small"
  {onClose}
>
  {#snippet prompt()}
    <Text>{$t('admin_user_reactivate_description', { values: { user: user.name, email: user.email } })}</Text>
  {/snippet}
</ConfirmModal>
