<script lang="ts">
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { locale } from '#lib/stores/preferences.store.ts';
  import { uploadAssetsStore } from '#lib/stores/upload.ts';
  import { getByteUnitString } from '#lib/utils/byte-units.ts';
  import { uploadExecutionQueue } from '#lib/utils/file-uploader.ts';
  import { warnBeforeUnload } from '#lib/utils/upload-guard.ts';
  import { acquireWakeLock, releaseWakeLock } from '#lib/utils/wakelock.svelte.ts';
  import { cancelUpload, getBaseUrl, listUploads, type UploadSessionSummaryDto } from '@immich/sdk';
  import { Icon, IconButton, modalManager, toastManager } from '@immich/ui';
  import { mdiCancel, mdiClose, mdiCloudUploadOutline, mdiCog, mdiImageOutline, mdiWindowMinimize } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { quartInOut } from 'svelte/easing';
  import { get } from 'svelte/store';
  import { fade, scale } from 'svelte/transition';
  import UploadAssetPreview from './UploadAssetPreview.svelte';

  let showDetail = $state(false);
  let showOptions = $state(false);
  let concurrency = $state(uploadExecutionQueue.concurrency);

  let { stats, isDismissible, isUploading, remainingUploads } = uploadAssetsStore;

  let hasRemaining = $derived($remainingUploads > 0);

  // Gallery (2026-12-22 — chunked-upload-design-2026-12-22.md §5.5): the paused reminder. Unfinished uploads
  // live on the server for 7 days; the list is fetched once this tab has nothing in flight, so the tab's own
  // uploads never show up as paused. A preview goes with each one because the iPhone Photos picker shows
  // pictures, not file names — that is how the clip is recognised again.
  let pausedUploads = $state<UploadSessionSummaryDto[]>([]);
  const paused = $derived($isUploading ? [] : pausedUploads);

  const refreshPausedUploads = async () => {
    if (!authManager.authenticated) {
      pausedUploads = [];
      return;
    }

    try {
      pausedUploads = await listUploads();
    } catch {
      // the reminder is best-effort: a refusal or being offline simply shows nothing
      pausedUploads = [];
    }
  };

  // Gallery (2026-12-23): the ✕ on a paused row DELETES the session and the bytes already uploaded (the re-pick
  // then starts from 0 %). A bare close icon read as "hide this message" — once on a phone that cost a 20 %
  // upload — so it now names what it does and asks first (owner decision, 2026-12-23).
  const discardPausedUpload = async (item: UploadSessionSummaryDto) => {
    const confirmed = await modalManager.showDialog({
      title: $t('upload_paused_discard_title'),
      prompt: $t('upload_paused_discard_prompt', {
        values: {
          percent: Math.floor((item.receivedBytes / Math.max(item.size, 1)) * 100),
          received: getByteUnitString(item.receivedBytes, get(locale)),
          size: getByteUnitString(item.size, get(locale)),
        },
      }),
      confirmText: $t('upload_paused_discard_confirm'),
      confirmColor: 'danger',
    });
    if (!confirmed) {
      return;
    }

    try {
      await cancelUpload({ id: item.sessionId });
    } catch {
      // a session that already expired is just as gone
    }
    await refreshPausedUploads();
  };

  const formatStartedAt = (createdAt: string) => {
    const started = DateTime.fromISO(createdAt);
    const activeLocale = get(locale);
    const format = activeLocale === 'default' ? undefined : activeLocale;
    return started.isValid ? started.toLocaleString(DateTime.TIME_SIMPLE, { locale: format }) : '';
  };

  onMount(() => {
    void refreshPausedUploads();
  });

  $effect(() => {
    if (!$isUploading) {
      void refreshPausedUploads();
    }
  });

  $effect(() => {
    if ($isUploading || paused.length > 0) {
      showDetail = true;
    }
  });

  // the upload-in-progress guard: the browser's own prompt, only while something is uploading
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    warnBeforeUnload(event, $remainingUploads);
  };

  $effect(() => {
    if (hasRemaining) {
      void acquireWakeLock();
    } else {
      void releaseWakeLock();
    }
  });
</script>

<svelte:window onbeforeunload={onBeforeUnload} />

{#if $isUploading || paused.length > 0}
  <div
    in:fade={{ duration: 250 }}
    out:fade={{ duration: 250 }}
    onoutroend={() => {
      if ($stats.errors > 0) {
        toastManager.danger($t('upload_errors', { values: { count: $stats.errors } }));
      } else if ($stats.success > 0) {
        toastManager.primary($t('upload_success'));
      }
      if ($stats.duplicates > 0) {
        toastManager.warning($t('upload_skipped_duplicates', { values: { count: $stats.duplicates } }));
      }
      uploadAssetsStore.reset();
    }}
    class="fixed inset-e-16 bottom-6 z-60"
  >
    {#if showDetail}
      <div
        in:scale={{ duration: 250, easing: quartInOut }}
        class="w-81 rounded-xl border border-gray-200 bg-subtle p-4 text-sm shadow-xs dark:border-subtle"
      >
        <div class="place-item-center mb-4 flex justify-between">
          <div class="flex flex-col gap-1">
            {#if $isUploading}
              <p class="text-xm immich-form-label">
                {$t('upload_progress', {
                  values: {
                    remaining: $remainingUploads,
                    processed: $stats.total - $remainingUploads,
                    total: $stats.total,
                  },
                })}
              </p>
              <p class="text-xs immich-form-label">
                {$t('upload_status_uploaded')}
                <span class="text-success">{$stats.success.toLocaleString($locale)}</span>
                -
                {$t('upload_status_errors')}
                <span class="text-danger">{$stats.errors.toLocaleString($locale)}</span>
                -
                {$t('upload_status_duplicates')}
                <span class="text-warning">{$stats.duplicates.toLocaleString($locale)}</span>
              </p>
            {/if}
            {#if paused.length > 0}
              <p class="text-xm immich-form-label" data-testid="upload-paused-title">
                {$t('upload_paused_title', { values: { count: paused.length } })}
              </p>
            {/if}
          </div>
          <div class="flex flex-col items-end">
            <div class="flex flex-row">
              {#if $isUploading}
                <IconButton
                  variant="ghost"
                  shape="round"
                  color="secondary"
                  icon={mdiCog}
                  size="small"
                  onclick={() => (showOptions = !showOptions)}
                  aria-label={$t('toggle_settings')}
                />
              {/if}
              <IconButton
                variant="ghost"
                shape="round"
                color="secondary"
                aria-label={$t('minimize')}
                icon={mdiWindowMinimize}
                size="small"
                onclick={() => (showDetail = false)}
              />
            </div>
            {#if $isDismissible}
              <IconButton
                variant="ghost"
                shape="round"
                color="secondary"
                aria-label={$t('dismiss_all_errors')}
                icon={mdiCancel}
                size="small"
                onclick={() => uploadAssetsStore.dismissErrors()}
              />
            {/if}
          </div>
        </div>
        {#if showOptions}
          <div class="mb-4 max-h-100 immich-scrollbar overflow-y-auto rounded-lg">
            <div class="flex h-6.5 place-items-center gap-1">
              <label class="immich-form-label" for="upload-concurrency">{$t('upload_concurrency')}</label>
            </div>
            <input
              class="immich-form-input w-full"
              aria-labelledby={$t('upload_concurrency')}
              id="upload-concurrency"
              name={$t('upload_concurrency')}
              type="number"
              min="1"
              max="50"
              step="1"
              bind:value={concurrency}
              onchange={() => (uploadExecutionQueue.concurrency = concurrency)}
            />
          </div>
        {/if}
        <div class="flex max-h-[400px] immich-scrollbar flex-col gap-2 overflow-y-auto rounded-lg">
          {#each $uploadAssetsStore as uploadAsset (uploadAsset.id)}
            <UploadAssetPreview {uploadAsset} />
          {/each}
        </div>
        {#if paused.length > 0}
          <div class="mt-2 flex flex-col gap-2" data-testid="upload-paused-list">
            {#each paused as item (item.sessionId)}
              <div
                class="flex items-center gap-2 rounded-xl border border-gray-300 bg-primary/10 p-2 text-xs dark:border-subtle"
                data-testid="upload-paused-item"
              >
                {#if item.hasPreview}
                  <img
                    src={`${getBaseUrl()}/uploads/${item.sessionId}/preview`}
                    alt=""
                    class="size-12 shrink-0 rounded-md object-cover"
                    data-testid="upload-paused-preview"
                  />
                {:else}
                  <div
                    class="flex size-12 shrink-0 items-center justify-center rounded-md bg-gray-200 text-gray-500 dark:bg-gray-700"
                    data-testid="upload-paused-placeholder"
                  >
                    <Icon icon={mdiImageOutline} size="20" />
                  </div>
                {/if}
                <div class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate text-xs font-medium" data-testid="upload-paused-name">{item.filename}</span>
                  <span class="text-gray-500" data-testid="upload-paused-progress">
                    {Math.floor((item.receivedBytes / Math.max(item.size, 1)) * 100)}% ({getByteUnitString(
                      item.receivedBytes,
                      $locale,
                    )} of {getByteUnitString(item.size, $locale)}){#if item.albumName}
                      · {item.albumName}{/if}
                  </span>
                  <span class="text-gray-500" data-testid="upload-paused-hint">{$t('upload_paused_select')}</span>
                  <span class="text-gray-500" data-testid="upload-paused-started"
                    >{formatStartedAt(item.createdAt)}</span
                  >
                </div>
                <IconButton
                  variant="ghost"
                  shape="round"
                  color="secondary"
                  size="small"
                  icon={mdiClose}
                  aria-label={$t('upload_paused_discard')}
                  onclick={() => void discardPausedUpload(item)}
                  data-testid="upload-paused-discard"
                />
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {:else}
      <div class="rounded-full">
        <button
          type="button"
          in:scale={{ duration: 250, easing: quartInOut }}
          onclick={() => (showDetail = true)}
          class="absolute -inset-s-4 -top-4 flex size-10 place-content-center place-items-center rounded-full bg-primary p-5 text-xs text-light"
        >
          {($isUploading ? $remainingUploads : paused.length).toLocaleString($locale)}
        </button>
        {#if $stats.errors > 0}
          <button
            type="button"
            in:scale={{ duration: 250, easing: quartInOut }}
            onclick={() => (showDetail = true)}
            class="absolute -inset-e-4 -top-4 flex size-10 place-content-center place-items-center rounded-full bg-danger p-5 text-xs text-light"
          >
            {$stats.errors.toLocaleString($locale)}
          </button>
        {/if}
        <button
          type="button"
          in:scale={{ duration: 250, easing: quartInOut }}
          onclick={() => (showDetail = true)}
          class="flex size-16 place-content-center place-items-center rounded-full bg-subtle p-5 text-sm text-primary shadow-lg"
        >
          <div class="animate-pulse">
            <Icon icon={mdiCloudUploadOutline} size="30" />
          </div>
        </button>
      </div>
    {/if}
  </div>
{/if}
