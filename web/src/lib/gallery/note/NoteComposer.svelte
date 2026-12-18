<script lang="ts">
  import DateInput from '#lib/elements/DateInput.svelte';
  import { getAlbumPeopleQuery } from '#lib/gallery/album-people/album-people.ts';
  import { eventManager } from '#lib/managers/event-manager.svelte.ts';
  import { invalidateAlbum } from '#lib/queries/album.query.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { AssetMediaStatus, createNote, setAssetPeople, type AlbumResponseDto } from '@immich/sdk';
  import { Button, Icon, Label, Modal, ModalBody, ModalFooter, Text, Textarea, toastManager } from '@immich/ui';
  import { mdiCheckboxBlankOutline, mdiCheckboxMarkedOutline } from '@mdi/js';
  import { createQuery } from '@tanstack/svelte-query';
  import { t } from 'svelte-i18n';
  import { SvelteSet } from 'svelte/reactivity';

  // Write a note in an album (note-asset-type plan Phase 5; album-people-plan-2026-12-16, Phase D).
  // A note is a text-only memory: POST /albums/:id/notes stores the body in the caption field and
  // places it in the album; the day defaults to today. The optional people picker tags the note with
  // the album's own people (PUT /assets/:id/people) right after the note exists.
  interface Props {
    album: AlbumResponseDto;
    onClose: () => void;
  }

  let { album, onClose }: Props = $props();

  const todayKey = () => {
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  };

  let text = $state('');
  // svelte-ignore state_referenced_locally
  let date = $state(todayKey());
  const selected = new SvelteSet<string>();
  let busy = $state(false);
  let failure = $state('');

  const query = createQuery(
    () => getAlbumPeopleQuery(album.id),
    () => queryClient,
  );
  const people = $derived(query.data ?? album.people ?? []);

  const toggle = (personId: string) => {
    if (selected.has(personId)) {
      selected.delete(personId);
    } else {
      selected.add(personId);
    }
  };

  const save = async () => {
    const body = text.trim();
    if (!body || busy) {
      return;
    }
    busy = true;
    failure = '';
    try {
      // Noon in the browser's timezone: the day the user picked is the day the memory shows on (the
      // API needs a timezone designator, so send the UTC instant for that local noon).
      const takenAt = new Date(`${date}T12:00:00`).toISOString();
      const result = await createNote({ id: album.id, createNoteDto: { text: body, takenAt } });
      if (selected.size > 0) {
        await setAssetPeople({ id: result.id, setAssetPeopleDto: { personIds: [...selected] } });
      }
      // Same event the album-asset mutations emit, so an open album timeline reloads; invalidateAlbum
      // covers the album counts and the calendar's day buckets (same query-key prefix).
      eventManager.emit('AlbumAddAssets', { assetIds: [result.id], albumIds: [album.id] });
      await invalidateAlbum(album.id);
      if (result.status === AssetMediaStatus.Duplicate) {
        toastManager.info($t('album_note_duplicate'));
      } else {
        toastManager.success($t('album_note_created'));
      }
      onClose();
    } catch (error) {
      failure = handleError(error, $t('album_note_save_failed')) ?? $t('album_note_save_failed');
      busy = false;
    }
  };
</script>

<Modal title={$t('album_add_write_note')} {onClose} size="small">
  <ModalBody>
    <div class="flex flex-col gap-3">
      <div>
        <Label for="note-composer-date" class="mb-1 block">{$t('album_note_date')}</Label>
        <DateInput
          id="note-composer-date"
          type="date"
          class="immich-form-input w-full"
          bind:value={date}
          data-testid="note-composer-date"
        />
      </div>

      <Textarea
        bind:value={text}
        placeholder={$t('album_note_placeholder')}
        class="min-h-28"
        data-testid="note-composer-text"
      />

      {#if people.length > 0}
        <div>
          <Text size="small" color="muted">{$t('album_people_pick')}</Text>
          <div class="flex flex-col gap-1 pt-1" role="group" aria-label={$t('album_people_pick')}>
            {#each people as person (person.id)}
              {@const checked = selected.has(person.id)}
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                aria-label={person.name}
                class="flex items-center gap-3 rounded-lg px-2 py-2 text-start hover:bg-subtle dark:hover:bg-gray-500/20"
                onclick={() => toggle(person.id)}
                data-testid="note-composer-person"
              >
                <Icon icon={checked ? mdiCheckboxMarkedOutline : mdiCheckboxBlankOutline} size="20" />
                <span>{person.name}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}

      {#if failure}
        <Text size="small" class="text-danger" data-testid="note-composer-failure">{failure}</Text>
      {/if}
    </div>
  </ModalBody>
  <ModalFooter>
    <Button color="secondary" onclick={onClose}>{$t('cancel')}</Button>
    <Button disabled={busy || !text.trim()} onclick={() => void save()} data-testid="note-composer-save">
      {$t('save')}
    </Button>
  </ModalFooter>
</Modal>
