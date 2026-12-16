<script lang="ts">
  import { t } from 'svelte-i18n';
  import type { FilterMediaType } from './filter-panel';

  interface Props {
    selected: FilterMediaType;
    availableMediaTypes?: string[];
    onTypeChange: (type: FilterMediaType) => void;
  }

  let { selected, availableMediaTypes, onTypeChange }: Props = $props();

  let allOptions = $derived<Array<{ value: FilterMediaType; label: string; assetType?: string }>>([
    { value: 'all', label: $t('all') },
    { value: 'image', label: $t('photos'), assetType: 'IMAGE' },
    { value: 'video', label: $t('videos'), assetType: 'VIDEO' },
    { value: 'note', label: $t('notes'), assetType: 'NOTE' },
  ]);

  let options = $derived(
    availableMediaTypes && availableMediaTypes.length > 0
      ? allOptions.filter(
          (o) => o.value === 'all' || o.value === selected || availableMediaTypes.includes(o.assetType!),
        )
      : allOptions,
  );
</script>

<div class="flex gap-1.5" data-testid="media-type-filter">
  {#each options as option (option.value)}
    {const isActive = $derived(selected === option.value)}
    {const isOrphaned = $derived(
      availableMediaTypes !== undefined &&
        option.assetType !== undefined &&
        !availableMediaTypes.includes(option.assetType),
    )}
    <button
      type="button"
      class="rounded-lg border px-2.5 py-1 text-xs {isOrphaned ? 'opacity-50' : ''}
        {isActive
        ? 'border-immich-primary bg-immich-primary/10 text-immich-primary dark:border-immich-dark-primary dark:bg-immich-dark-primary/20 dark:text-immich-dark-primary'
        : 'border-gray-200 text-gray-500 dark:border-gray-700 dark:text-gray-400'}"
      onclick={() => onTypeChange(option.value)}
      data-testid="media-type-{option.value}"
    >
      {option.label}
    </button>
  {/each}
</div>
