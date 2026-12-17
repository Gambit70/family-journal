import { ALL_FILTER_SECTIONS, type FilterSection } from '#lib/components/filter-panel/filter-panel.ts';
import { buildAlbumAssetPickerFilterConfig, buildAlbumDetailFilterConfig } from '#lib/utils/album-filter-config.ts';
import { buildMapFilterConfig } from '#lib/utils/map-filter-config.ts';
import { buildRecentlyAddedFilterConfig } from '#lib/utils/recently-added-filter-config.ts';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@immich/sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@immich/sdk')>();
  return {
    ...actual,
    getFilterSuggestions: vi.fn().mockResolvedValue({
      countries: [],
      cameraMakes: [],
      tags: [],
      people: [],
      ratings: [],
      mediaTypes: [],
      hasUnnamedPeople: false,
      hasFavorites: false,
      hasAssetsInAlbum: false,
      hasAssetsNotInAlbum: false,
    }),
    getSearchSuggestions: vi.fn().mockResolvedValue([]),
  };
});

/**
Regression guard for #802 — "Filter panel options differ between views".

Every surface renders the same filter sections in the same order, derived from the single
`ALL_FILTER_SECTIONS` source of truth. A surface may only drop a section when the server
physically cannot honour it there; each such exclusion is listed below with its reason, so a
new divergence has to be argued for in code review rather than appearing by omission.
*/
const DOCUMENTED_EXCLUSIONS: Record<string, { sections: FilterSection[]; reason: string }> = {
  'album detail': {
    sections: ['albums'],
    // gallery/utils/time-bucket-filter.ts guards both isInAlbum and isNotInAlbum with `&& !options.albumId`, so
    // inside a single album they are silently dropped by the server. isInAlbum would be a
    // tautology and isNotInAlbum an always-empty set — rendering them would be a dead control.
    reason: 'server drops isInAlbum/isNotInAlbum when scoped to one album',
  },
  // album-people-plan-2026-12-16, Phase C: an album's people list belongs to that album. A surface
  // with no album has no such list to offer — there is nothing to populate the section with.
  map: {
    sections: ['albumPeople'],
    reason: 'album people are per-album; the map (and the Photos / Spaces surfaces that share its config) has no album people list',
  },
  'album asset picker': {
    sections: ['albumPeople'],
    reason: "the picker browses the caller's library/space, not an album, so it has no album people list",
  },
  'recently added': {
    sections: ['albumPeople'],
    reason: 'Recently Added is not album-scoped; it has no album people list',
  },
};

/** The exact section list a surface is expected to offer: the canonical list minus its documented exclusions. */
const expectedSections = (surface: string) => {
  const excluded = new Set(DOCUMENTED_EXCLUSIONS[surface]?.sections ?? []);
  return ALL_FILTER_SECTIONS.filter((section) => !excluded.has(section));
};

describe('filter section parity (#802)', () => {
  it('exposes every section on the map view', () => {
    expect(buildMapFilterConfig().sections).toEqual(expectedSections('map'));
  });

  it('exposes every section on the map view when scoped to a space', () => {
    expect(buildMapFilterConfig('space-1').sections).toEqual(expectedSections('map'));
  });

  it('exposes every section on the album asset picker', () => {
    // The picker is NOT album-scoped server-side: `timelineAlbumId` is stripped from the request
    // (lib/gallery/timeline/request-options.ts), so isInAlbum/isNotInAlbum work here and are
    // in fact the most useful way to find un-filed photos to add.
    expect(buildAlbumAssetPickerFilterConfig().sections).toEqual(expectedSections('album asset picker'));
  });

  it('exposes every section on the Recently Added view', () => {
    // Recently Added (#805) landed after this guard was written; it is own+partner scoped but
    // otherwise unrestricted, so it carries the full list like Photos does.
    expect(buildRecentlyAddedFilterConfig().sections).toEqual(expectedSections('recently added'));
  });

  it('exposes every section except the documented exclusion on album detail', () => {
    expect(buildAlbumDetailFilterConfig('album-1').sections).toEqual(expectedSections('album detail'));
  });

  it('renders the album people section on album detail only', () => {
    expect(buildAlbumDetailFilterConfig('album-1').sections).toContain('albumPeople');
    expect(buildMapFilterConfig().sections).not.toContain('albumPeople');
    expect(buildAlbumAssetPickerFilterConfig().sections).not.toContain('albumPeople');
    expect(buildRecentlyAddedFilterConfig().sections).not.toContain('albumPeople');
  });

  it('includes the text section on every surface that is not documented as excluding it', () => {
    // The concrete #802 report: Map showed 9 sections, Photos showed 10 — "Text" was missing.
    for (const sections of [
      buildMapFilterConfig().sections,
      buildMapFilterConfig('space-1').sections,
      buildAlbumDetailFilterConfig('album-1').sections,
      buildAlbumAssetPickerFilterConfig().sections,
      buildRecentlyAddedFilterConfig().sections,
    ]) {
      expect(sections).toContain('text');
    }
  });

  it('keeps every surface ordered consistently with the canonical list', () => {
    for (const sections of [
      buildMapFilterConfig().sections,
      buildAlbumDetailFilterConfig('album-1').sections,
      buildAlbumAssetPickerFilterConfig().sections,
      buildRecentlyAddedFilterConfig().sections,
    ]) {
      const canonicalPositions = sections.map((section) => ALL_FILTER_SECTIONS.indexOf(section));

      expect(canonicalPositions).toEqual([...canonicalPositions].sort((a, b) => a - b));
      expect(canonicalPositions).not.toContain(-1);
    }
  });

  it('never lets a surface invent a section outside the canonical list', () => {
    const canonical = new Set<string>(ALL_FILTER_SECTIONS);

    for (const sections of [
      buildMapFilterConfig().sections,
      buildAlbumDetailFilterConfig('album-1').sections,
      buildAlbumAssetPickerFilterConfig().sections,
      buildRecentlyAddedFilterConfig().sections,
    ]) {
      for (const section of sections) {
        expect(canonical.has(section)).toBe(true);
      }
    }
  });
});
