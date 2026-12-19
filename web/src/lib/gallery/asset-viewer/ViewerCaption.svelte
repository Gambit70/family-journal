<script lang="ts">
  import type { AssetResponseDto } from '@immich/sdk';

  // The memory's caption as plain text under the photo in the viewer (owner feedback after Phase E,
  // 2026-12-19: reading a caption should not need the info panel open). The text is the same
  // `exifInfo.description` field the review list and the info pane edit; a note keeps its own viewer
  // and is not given a caption band by AssetViewer.
  interface Props {
    asset: AssetResponseDto;
  }

  let { asset }: Props = $props();

  const caption = $derived((asset.exifInfo?.description ?? '').trim());
</script>

{#if caption}
  <p
    class="line-clamp-4 shrink-0 bg-black px-4 pt-3 pb-4 text-center text-sm leading-snug break-words whitespace-pre-wrap text-white sm:text-base"
    data-testid="viewer-caption"
  >
    {caption}
  </p>
{/if}
