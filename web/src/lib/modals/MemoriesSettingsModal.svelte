<script lang="ts">
  import { userPreferencesManager, type MemoriesPreferences } from '#lib/managers/user-preferences-manager.svelte.ts';
  import { Field, FormModal, Stack, Switch } from '@immich/ui';
  import { t } from 'svelte-i18n';

  type Props = {
    onClose: (settings?: MemoriesPreferences) => void;
  };

  let { onClose }: Props = $props();
  // Copy the known fields only, so a legacy `onlyFavorites` key from localStorage is dropped on save.
  let settings = $state<MemoriesPreferences>({ showUpcoming: userPreferencesManager.memories.showUpcoming });

  const onSubmit = () => {
    onClose(settings);
  };
</script>

<FormModal title={$t('filters')} {onClose} {onSubmit} size="small">
  <Stack gap={4}>
    <Field label={$t('memories_show_upcoming')}>
      <Switch bind:checked={settings.showUpcoming} />
    </Field>
    <!-- Gallery fork (owner, 2026-12-28, album memories D): the favourites-only filter is gone with the save
         action — memories are read-only, nothing is ever saved. -->
  </Stack>
</FormModal>
