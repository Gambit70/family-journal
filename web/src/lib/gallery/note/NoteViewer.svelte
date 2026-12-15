<script lang="ts">
  import { locale } from '#lib/stores/preferences.store.ts';
  import type { AssetResponseDto } from '@immich/sdk';
  import { DateTime } from 'luxon';

  interface Props {
    asset: AssetResponseDto;
  }

  let { asset }: Props = $props();

  // A note is text alone (Gallery fork, 2026-12-15): the body lives in the caption field and
  // multi-paragraph text is kept by rendering it with whitespace preserved.
  const text = $derived(asset.exifInfo?.description ?? '');
  // localDateTime is the taken time spelled in UTC components, so its date part is the memory's day.
  const date = $derived(DateTime.fromISO((asset.localDateTime ?? '').slice(0, 10)));
  const dateLabel = $derived(
    date.isValid ? date.toLocaleString(DateTime.DATE_MED_WITH_WEEKDAY, { locale: $locale }) : '',
  );
</script>

<div class="flex size-full items-center justify-center overflow-auto p-4" data-testid="note-viewer">
  <article
    class="max-h-full w-full max-w-2xl overflow-auto rounded-xl bg-amber-50 p-6 text-gray-900 shadow-xl dark:bg-neutral-800 dark:text-neutral-100"
  >
    {#if dateLabel}
      <p class="mb-3 text-xs font-medium tracking-wide uppercase opacity-60" data-testid="note-viewer-date">
        {dateLabel}
      </p>
    {/if}
    <p class="text-base leading-relaxed break-words whitespace-pre-wrap" data-testid="note-viewer-text">{text}</p>
  </article>
</div>
