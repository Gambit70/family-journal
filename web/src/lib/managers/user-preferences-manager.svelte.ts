import { PersistedLocalStorage } from '#lib/utils/persisted.ts';
import { isEqual } from 'lodash-es';

// Gallery fork (owner, 2026-12-28, album memories D): `onlyFavorites` is gone — a memory is read-only, so
// nothing is ever saved and a favourites-only filter could only show an empty list.
export type MemoriesPreferences = {
  showUpcoming: boolean;
};

class UserPreferencesManager {
  #showDetailPanel = new PersistedLocalStorage<boolean>('asset-viewer-state', false);
  #showAssetPath = new PersistedLocalStorage<boolean>('asset-viewer-show-path', false);
  #showAssetOwners = new PersistedLocalStorage<boolean>('album-show-asset-owners', false);
  #defaultMemories: MemoriesPreferences = { showUpcoming: false };
  #memories = new PersistedLocalStorage<MemoriesPreferences>(
    'memories-settings',
    { ...this.#defaultMemories },
    {
      upgrade: 'merge',
    },
  );

  get showDetailPanel() {
    return this.#showDetailPanel.current;
  }

  set showDetailPanel(value: boolean) {
    this.#showDetailPanel.current = value;
  }

  get showAssetPath() {
    return this.#showAssetPath.current;
  }

  set showAssetPath(value: boolean) {
    this.#showAssetPath.current = value;
  }

  get showAssetOwners() {
    return this.#showAssetOwners.current;
  }

  set showAssetOwners(value: boolean) {
    this.#showAssetOwners.current = value;
  }

  get memories() {
    return this.#memories.current;
  }

  set memories(value: MemoriesPreferences) {
    this.#memories.current = value;
  }

  hasMemoryPreferences() {
    return !isEqual(this.memories, this.#defaultMemories);
  }
}

export const userPreferencesManager = new UserPreferencesManager();
