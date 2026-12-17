<script lang="ts">
  import { getAlbumPeopleQuery, invalidateAlbumPeople } from '#lib/gallery/album-people/album-people.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { getServerErrorMessage, handleError } from '#lib/utils/handle-error.ts';
  import {
    createAlbumPerson,
    removeAlbumPerson,
    updateAlbumPerson,
    type AlbumPersonResponseDto,
    type AlbumResponseDto,
  } from '@immich/sdk';
  import { Button, ConfirmModal, IconButton, Input, Modal, ModalBody, Text, modalManager } from '@immich/ui';
  import { mdiCheck, mdiClose, mdiDeleteOutline, mdiPencilOutline, mdiPlus } from '@mdi/js';
  import { createQuery } from '@tanstack/svelte-query';
  import { t } from 'svelte-i18n';

  interface Props {
    album: AlbumResponseDto;
    onClose: () => void;
  }

  let { album, onClose }: Props = $props();

  const query = createQuery(
    () => getAlbumPeopleQuery(album.id),
    () => queryClient,
  );
  // Fall back to the album response's own list while the query settles.
  const people = $derived(query.data ?? album.people ?? []);

  let draftName = $state('');
  let busy = $state(false);
  let failure = $state('');
  let editingId = $state<string>();
  let editName = $state('');

  const fail = (error: unknown) => {
    // Only the server's duplicate message is restated as the duplicate hint; every other failure (a
    // missing person, a permissions problem, a validation error) shows its own message instead of
    // "already in this album" — which is what mislabelled the uuid-validation failure on delete.
    const serverMessage = getServerErrorMessage(error) ?? '';
    if (serverMessage.toLowerCase().includes('already in this album')) {
      failure = $t('album_people_duplicate');
      return;
    }
    failure = handleError(error, $t('album_people_save_failed')) ?? $t('album_people_save_failed');
  };

  const addPerson = async () => {
    const name = draftName.trim();
    if (!name || busy) {
      return;
    }
    busy = true;
    failure = '';
    try {
      await createAlbumPerson({ id: album.id, createAlbumPersonDto: { name } });
      draftName = '';
      await invalidateAlbumPeople(album.id);
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  };

  const startEdit = (person: AlbumPersonResponseDto) => {
    editingId = person.id;
    editName = person.name;
    failure = '';
  };

  const cancelEdit = () => {
    editingId = undefined;
    editName = '';
  };

  const saveEdit = async (person: AlbumPersonResponseDto) => {
    const name = editName.trim();
    if (!name || busy) {
      return;
    }
    if (name === person.name) {
      cancelEdit();
      return;
    }
    busy = true;
    failure = '';
    try {
      await updateAlbumPerson({ id: album.id, personId: person.id, updateAlbumPersonDto: { name } });
      cancelEdit();
      await invalidateAlbumPeople(album.id);
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  };

  const removePerson = async (person: AlbumPersonResponseDto) => {
    // Deleting the person deletes its tags for good (album-people-plan decision 5) — say so first.
    const confirmed = await modalManager.show(ConfirmModal, {
      title: $t('album_people_remove_title', { values: { name: person.name } }),
      prompt: $t('album_people_remove_warning', { values: { name: person.name } }),
      confirmText: $t('remove'),
    });
    if (!confirmed) {
      return;
    }
    busy = true;
    failure = '';
    try {
      await removeAlbumPerson({ id: album.id, personId: person.id });
      if (editingId === person.id) {
        cancelEdit();
      }
      await invalidateAlbumPeople(album.id);
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  };
</script>

<Modal title={$t('album_people_manage')} {onClose} size="small">
  <ModalBody>
    <div class="flex flex-col gap-4">
      {#if people.length === 0}
        <Text size="small" color="muted">{$t('album_people_empty')}</Text>
      {:else}
        <ul class="flex flex-col gap-1" data-testid="album-people-list">
          {#each people as person (person.id)}
            <li class="flex min-h-10 items-center gap-2" data-testid="album-people-row">
              {#if editingId === person.id}
                <Input
                  bind:value={editName}
                  aria-label={$t('rename')}
                  data-testid="album-people-rename-input"
                  onkeydown={(event) => {
                    if (event.key === 'Enter') {
                      void saveEdit(person);
                    }
                    if (event.key === 'Escape') {
                      cancelEdit();
                    }
                  }}
                />
                <IconButton
                  icon={mdiCheck}
                  aria-label={$t('save')}
                  color="primary"
                  variant="ghost"
                  size="small"
                  disabled={busy || !editName.trim()}
                  onclick={() => void saveEdit(person)}
                />
                <IconButton
                  icon={mdiClose}
                  aria-label={$t('cancel')}
                  color="secondary"
                  variant="ghost"
                  size="small"
                  onclick={cancelEdit}
                />
              {:else}
                <span class="grow truncate">{person.name}</span>
                <IconButton
                  icon={mdiPencilOutline}
                  aria-label={$t('rename')}
                  color="secondary"
                  variant="ghost"
                  size="small"
                  disabled={busy}
                  onclick={() => startEdit(person)}
                />
                <IconButton
                  icon={mdiDeleteOutline}
                  aria-label={$t('remove')}
                  color="secondary"
                  variant="ghost"
                  size="small"
                  disabled={busy}
                  onclick={() => void removePerson(person)}
                />
              {/if}
            </li>
          {/each}
        </ul>
      {/if}

      <form
        class="flex items-center gap-2"
        onsubmit={(event) => {
          event.preventDefault();
          void addPerson();
        }}
      >
        <Input
          bind:value={draftName}
          placeholder={$t('name')}
          aria-label={$t('name')}
          data-testid="album-people-add-input"
        />
        <Button type="submit" leadingIcon={mdiPlus} size="small" disabled={busy || !draftName.trim()}>
          {$t('add')}
        </Button>
      </form>

      {#if failure}
        <Text size="small" class="text-danger" data-testid="album-people-failure">{failure}</Text>
      {/if}
    </div>
  </ModalBody>
</Modal>
