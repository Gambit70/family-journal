import AlbumPeopleFilter from '#lib/components/filter-panel/album-people-filter.svelte';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';

const people = [
  { id: 'p1', name: 'Alex' },
  { id: 'p2', name: 'Sam' },
];

describe('AlbumPeopleFilter', () => {
  it('lists the album people as toggle buttons', async () => {
    const screen = await render(AlbumPeopleFilter, { people, selectedIds: [], onSelectionChange: vi.fn() });
    const options = screen.getByTestId('album-people-filter-option');
    await expect.element(options.nth(0)).toHaveTextContent('Alex');
    await expect.element(options.nth(1)).toHaveTextContent('Sam');
  });

  it('adds a person to the selection', async () => {
    const onSelectionChange = vi.fn();
    const screen = await render(AlbumPeopleFilter, { people, selectedIds: ['p1'], onSelectionChange });
    await screen.getByTestId('album-people-filter-option').nth(1).click();
    expect(onSelectionChange).toHaveBeenCalledWith(['p1', 'p2']);
  });

  it('removes a selected person', async () => {
    const onSelectionChange = vi.fn();
    const screen = await render(AlbumPeopleFilter, { people, selectedIds: ['p1', 'p2'], onSelectionChange });
    await screen.getByTestId('album-people-filter-option').nth(0).click();
    expect(onSelectionChange).toHaveBeenCalledWith(['p2']);
  });

  it('marks selected people pressed', async () => {
    const screen = await render(AlbumPeopleFilter, { people, selectedIds: ['p2'], onSelectionChange: vi.fn() });
    await expect
      .element(screen.getByTestId('album-people-filter-option').nth(0))
      .toHaveAttribute('aria-pressed', 'false');
    await expect
      .element(screen.getByTestId('album-people-filter-option').nth(1))
      .toHaveAttribute('aria-pressed', 'true');
  });
});
