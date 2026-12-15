<script lang="ts">
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { getAssetInfo } from '@immich/sdk';
  import { Icon } from '@immich/ui';
  import { mdiNoteTextOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  interface Props {
    assetId: string;
    class?: string;
  }

  let { assetId, class: className = '' }: Props = $props();

  // A note is text alone (Gallery fork, 2026-12-15): the card shows the opening of the body, which the
  // server keeps in the caption field (exifInfo.description). Fetched per visible card.
  let text = $state<string | null>(null);

  $effect(() => {
    let cancelled = false;
    void getAssetInfo({ ...authManager.params, id: assetId })
      .then((info) => {
        if (!cancelled) {
          text = info.exifInfo?.description ?? '';
        }
      })
      .catch(() => {
        if (!cancelled) {
          text = '';
        }
      });
    return () => {
      cancelled = true;
    };
  });
</script>

<div
  class={[
    'absolute inset-0 flex flex-col justify-between gap-1 overflow-hidden bg-amber-50 p-2 text-left text-gray-900 dark:bg-neutral-800 dark:text-neutral-100',
    className,
  ]}
  data-testid="note-thumbnail"
>
  <p class="line-clamp-6 text-[11px] leading-snug break-words whitespace-pre-wrap" data-testid="note-thumbnail-text">
    {text ?? ''}
  </p>
  <span class="flex items-center gap-1 text-[10px] font-semibold tracking-wide uppercase opacity-60">
    <Icon icon={mdiNoteTextOutline} size="14" />
    {$t('note_card_label')}
  </span>
</div>
