<script lang="ts">
  import type { PersonOption } from './filter-panel';
  import { t } from 'svelte-i18n';

  // Album people filter (album-people-plan-2026-12-16, Phase C): pick from the album's own people
  // list. Multi-select is ANY-OF — a memory tagged with any chosen person matches.
  interface Props {
    people: PersonOption[];
    selectedIds: string[];
    onSelectionChange: (ids: string[]) => void;
  }

  let { people, selectedIds, onSelectionChange }: Props = $props();

  function toggle(id: string) {
    const isSelected = selectedIds.includes(id);
    onSelectionChange(isSelected ? selectedIds.filter((p) => p !== id) : [...selectedIds, id]);
  }
</script>

<div data-testid="album-people-filter">
  {#if people.length === 0}
    <p class="text-sm text-gray-400 dark:text-gray-500" data-testid="album-people-filter-empty">
      {$t('album_people_empty')}
    </p>
  {:else}
    <div class="flex flex-col">
      {#each people as person (person.id)}
        {@const selected = selectedIds.includes(person.id)}
        <button
          type="button"
          class="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-subtle"
          onclick={() => toggle(person.id)}
          aria-pressed={selected}
          data-testid="album-people-filter-option"
        >
          <div
            class="flex size-4 shrink-0 items-center justify-center rounded-sm {selected
              ? 'bg-immich-primary dark:bg-immich-dark-primary'
              : 'border border-gray-400 dark:border-gray-500'}"
          >
            {#if selected}
              <svg viewBox="0 0 24 24" class="size-3 text-white dark:text-black">
                <path fill="currentColor" d="M21,7L9,19L3.5,13.5L4.91,12.09L9,16.17L19.59,5.59L21,7Z" />
              </svg>
            {/if}
          </div>
          <span>{person.name}</span>
        </button>
      {/each}
    </div>
  {/if}
</div>
