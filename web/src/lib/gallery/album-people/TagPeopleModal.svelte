<script lang="ts">
  import { getAlbumPeopleQuery, saveMemoryPeople } from '#lib/gallery/album-people/album-people.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import type { AlbumResponseDto } from '@immich/sdk';
  import { Button, Icon, Modal, ModalBody, ModalFooter, Text } from '@immich/ui';
  import { mdiCheckboxBlankOutline, mdiCheckboxMarkedOutline } from '@mdi/js';
  import { createQuery } from '@tanstack/svelte-query';
  import { t } from 'svelte-i18n';
  import { SvelteSet } from 'svelte/reactivity';

  // Tag people on a memory — or on a selection (album-people-plan-2026-12-16). The picker offers
  // ONLY this album's people and replaces the memory's tag set with the chosen people; the server
  // rejects a person that does not belong to an album holding the memory.
  interface Props {
    album: AlbumResponseDto;
    assetIds: string[];
    /** The tags already on the memory (or the tags every selected memory shares), pre-ticked. */
    initialPersonIds?: string[];
    onClose: () => void;
  }

  let { album, assetIds, initialPersonIds = [], onClose }: Props = $props();

  const query = createQuery(
    () => getAlbumPeopleQuery(album.id),
    () => queryClient,
  );
  const people = $derived(query.data ?? album.people ?? []);

  const selected = new SvelteSet<string>(initialPersonIds);
  let busy = $state(false);

  const toggle = (personId: string) => {
    if (selected.has(personId)) {
      selected.delete(personId);
    } else {
      selected.add(personId);
    }
  };

  const save = async () => {
    if (busy) {
      return;
    }
    busy = true;
    try {
      const personIds = [...selected];
      for (const assetId of assetIds) {
        await saveMemoryPeople(assetId, personIds);
      }
      onClose();
    } catch (error) {
      handleError(error, $t('album_people_save_failed'));
      busy = false;
    }
  };
</script>

<Modal title={$t('album_people_tag')} {onClose} size="small">
  <ModalBody>
    <div class="flex flex-col gap-4">
      {#if people.length === 0}
        {#if query.isPending && !album.people}
          <Text size="small" color="muted" data-testid="album-people-loading">{$t('loading')}</Text>
        {:else}
          <Text size="small" color="muted">{$t('album_people_none')}</Text>
        {/if}
      {:else}
        <Text size="small" color="muted">{$t('album_people_pick')}</Text>
        <div class="flex flex-col gap-1" role="group" aria-label={$t('album_people_pick')}>
          {#each people as person (person.id)}
            {@const checked = selected.has(person.id)}
            <button
              type="button"
              role="checkbox"
              aria-checked={checked}
              aria-label={person.name}
              class="flex items-center gap-3 rounded-lg px-2 py-2 text-start hover:bg-subtle dark:hover:bg-gray-500/20"
              onclick={() => toggle(person.id)}
              data-testid="album-people-option"
            >
              <Icon icon={checked ? mdiCheckboxMarkedOutline : mdiCheckboxBlankOutline} size="20" />
              <span>{person.name}</span>
            </button>
          {/each}
        </div>
      {/if}
    </div>
  </ModalBody>
  <ModalFooter>
    <Button color="secondary" onclick={onClose}>{$t('cancel')}</Button>
    <Button disabled={busy} onclick={() => void save()} data-testid="album-people-save">{$t('save')}</Button>
  </ModalFooter>
</Modal>
