<script lang="ts">
  import { getAlbumPeopleQuery, refreshMemory } from '#lib/gallery/album-people/album-people.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { locale } from '#lib/stores/preferences.store.ts';
  import { getAssetMediaUrl } from '#lib/utils.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { AssetMediaSize, getAssetInfo, setAssetPeople, updateAsset, type AlbumResponseDto } from '@immich/sdk';
  import { Button, Icon, Modal, ModalBody, ModalFooter, Text, Textarea, toastManager } from '@immich/ui';
  import { mdiCheckboxBlankOutline, mdiCheckboxMarkedOutline } from '@mdi/js';
  import { createQuery } from '@tanstack/svelte-query';
  import { DateTime } from 'luxon';
  import { t } from 'svelte-i18n';
  import { SvelteSet } from 'svelte/reactivity';

  // The upload review list (album-people-plan-2026-12-16, Phase E). After an upload into an album,
  // each new memory is listed with its OWN caption box and people checkboxes — tags and captions
  // are per memory, never one prompt applied to the whole upload. Post-upload on purpose: the rows
  // carry the real EXIF date and the real asset ids (a duplicate arrives as the existing memory's
  // id), and closing without saving skips the list without undoing the upload.
  interface Props {
    album: AlbumResponseDto;
    assetIds: string[];
    onClose: () => void;
  }

  interface ReviewItem {
    id: string;
    /** The memory's day: localDateTime's date part, as the note viewer reads it. */
    day: string;
    /** The caption the memory already had (empty for a new upload) — what Save compares against. */
    description: string;
    caption: string;
    selected: SvelteSet<string>;
  }

  let { album, assetIds, onClose }: Props = $props();

  const query = createQuery(
    () => getAlbumPeopleQuery(album.id),
    () => queryClient,
  );
  const people = $derived(query.data ?? album.people ?? []);

  let items = $state<ReviewItem[]>([]);
  let loading = $state(true);
  let busy = $state(false);
  let failure = $state('');

  const blank = (id: string, description = ''): ReviewItem => ({
    id,
    day: '',
    description,
    caption: description,
    selected: new SvelteSet<string>(),
  });

  $effect(() => {
    let cancelled = false;
    void (async () => {
      const loaded: ReviewItem[] = [];
      for (const id of assetIds) {
        try {
          const info = await getAssetInfo({ id });
          const item = blank(id, info.exifInfo?.description ?? '');
          item.day = (info.localDateTime ?? '').slice(0, 10);
          loaded.push(item);
        } catch {
          // The row still works without its thumbnail and date: a caption is saved by id alone.
          loaded.push(blank(id));
        }
      }
      if (!cancelled) {
        items = loaded;
        loading = false;
      }
    })();
    return () => {
      cancelled = true;
    };
  });

  const dayLabel = (day: string) => {
    const date = DateTime.fromISO(day);
    return date.isValid ? date.toLocaleString(DateTime.DATE_MED_WITH_WEEKDAY, { locale: $locale }) : '';
  };

  const toggle = (item: ReviewItem, personId: string) => {
    if (item.selected.has(personId)) {
      item.selected.delete(personId);
    } else {
      item.selected.add(personId);
    }
  };

  const save = async () => {
    if (busy || loading) {
      return;
    }
    busy = true;
    failure = '';
    try {
      for (const item of items) {
        const caption = item.caption.trim();
        const captionChanged = caption !== item.description;
        const personIds = [...item.selected];
        if (!captionChanged && personIds.length === 0) {
          continue;
        }
        if (captionChanged) {
          await updateAsset({ id: item.id, updateAssetDto: { description: caption } });
        }
        // An empty tick set writes nothing: a new upload has no tags either way, and a duplicate
        // must not lose tags the owner left alone.
        if (personIds.length > 0) {
          await setAssetPeople({ id: item.id, setAssetPeopleDto: { personIds } });
        }
        // One re-read per changed memory pushes the new caption and tags into the open viewer.
        await refreshMemory(item.id);
      }
      toastManager.success($t('album_upload_review_saved'));
      onClose();
    } catch (error) {
      failure = handleError(error, $t('album_upload_review_save_failed')) ?? $t('album_upload_review_save_failed');
      busy = false;
    }
  };
</script>

<Modal title={$t('album_upload_review_title')} {onClose} size="small">
  <ModalBody>
    <div class="flex max-h-[60vh] flex-col gap-3 overflow-y-auto" data-testid="upload-review-list">
      {#if loading}
        <Text size="small" color="muted" data-testid="upload-review-loading">{$t('loading')}</Text>
      {:else}
        <Text size="small" color="muted">{$t('album_upload_review_hint')}</Text>
        {#each items as item (item.id)}
          {@const label = dayLabel(item.day)}
          <div
            class="flex gap-3 rounded-lg border border-gray-200 p-2 dark:border-gray-700"
            data-testid="upload-review-item"
          >
            <img
              src={getAssetMediaUrl({ id: item.id, size: AssetMediaSize.Thumbnail })}
              alt=""
              draggable="false"
              class="size-20 shrink-0 rounded-md object-cover"
              data-testid="upload-review-thumbnail"
            />
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              {#if label}
                <Text size="small" color="muted" data-testid="upload-review-date">{label}</Text>
              {/if}
              <Textarea
                bind:value={item.caption}
                placeholder={$t('add_a_caption')}
                aria-label={$t('caption')}
                class="min-h-10"
                data-testid="upload-review-caption"
              />
              {#if people.length > 0}
                <div class="flex flex-wrap gap-x-3 gap-y-1" role="group" aria-label={$t('album_people_pick')}>
                  {#each people as person (person.id)}
                    {@const checked = item.selected.has(person.id)}
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      aria-label={person.name}
                      class="flex items-center gap-1.5 rounded-lg px-1 py-1 text-start text-sm hover:bg-subtle dark:hover:bg-gray-500/20"
                      onclick={() => toggle(item, person.id)}
                      data-testid="upload-review-person"
                    >
                      <Icon icon={checked ? mdiCheckboxMarkedOutline : mdiCheckboxBlankOutline} size="18" />
                      <span>{person.name}</span>
                    </button>
                  {/each}
                </div>
              {/if}
            </div>
          </div>
        {/each}
      {/if}
      {#if failure}
        <Text size="small" class="text-danger" data-testid="upload-review-failure">{failure}</Text>
      {/if}
    </div>
  </ModalBody>
  <ModalFooter>
    <Button color="secondary" onclick={onClose}>{$t('cancel')}</Button>
    <Button disabled={busy || loading} onclick={() => void save()} data-testid="upload-review-save">
      {$t('save')}
    </Button>
  </ModalFooter>
</Modal>
