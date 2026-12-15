import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Gallery-fork guard for the NOTE asset type (Family Journal 2026-12-15 note-asset-type plan, option B):
// a note is an asset row with no file on disk — its originalPath is a synthetic `note/<uuid>` marker — so
// no file-driven job may ever receive one. The exclusion lives in the repository queries; this spec fails
// when a query loses it (or a deletion/sync query gains it, which would strand deleted notes).
const readSrc = (relative: string) => readFileSync(join(process.cwd(), 'src', relative), 'utf8');
const methodBody = (source: string, name: string) => {
  const match = new RegExp(`\\n  (?:private )?${name}\\(`).exec(source);
  expect(match, `${name} not found`).not.toBeNull();
  const start = match!.index;
  const end = source.indexOf('\n  }', start);
  return source.slice(start, end === -1 ? undefined : end);
};

const jobRepository = readSrc('repositories/asset-job.repository.ts');

// Queries that need the exclusion themselves. The ones that delegate to a helper are checked through it.
const EXCLUDES_NOTES = [
  'getForSearchDuplicatesJob',
  'getForSidecarWriteJob',
  'getForSidecarCheckJob',
  'streamForThumbnailJob',
  'getForMigrationJob',
  'getForGenerateThumbnailJob',
  'getForMetadataExtraction',
  'streamForSearchDuplicates',
  'getForClipEncoding',
  'getForDetectFacesJob',
  'getForOcr',
  'streamForMetadataExtraction',
  'storageTemplateAssetQuery',
  'streamForSidecar',
  'streamForOcrJob',
  'streamForMigrationJob',
  'assetsWithPreviews',
];

// Deleting a trashed note must find it (the delete job only skips its file side), and a note syncs as an asset.
const KEEPS_NOTES = ['getForAssetDeletion', 'streamForDeletedJob', 'getForSyncAssets'];

describe('asset-job.repository NOTE exclusions', () => {
  it.each(EXCLUDES_NOTES)('%s never hands a NOTE to a file-driven job', (name) => {
    expect(methodBody(jobRepository, name)).toContain('AssetType.Note');
  });

  it.each(KEEPS_NOTES)('%s still finds a NOTE', (name) => {
    expect(methodBody(jobRepository, name)).not.toContain('AssetType.Note');
  });

  it('the storage-template and preview helpers cover both of their callers', () => {
    for (const caller of [
      'getForStorageTemplateJob',
      'streamForStorageTemplateJob',
      'streamForEncodeClip',
      'streamForDetectFacesJob',
    ]) {
      expect(methodBody(jobRepository, caller)).toMatch(/storageTemplateAssetQuery\(|assetsWithPreviews\(/);
    }
  });
});

describe('fork job queries NOTE exclusions', () => {
  const petFace = readSrc('gallery/repositories/pet-face.repository.ts');
  const cleanup = readSrc('gallery/repositories/cleanup.repository.ts');

  it.each(['getForPetDetection', 'streamForPetDetectionJob'])('pet-face %s excludes notes', (name) => {
    expect(methodBody(petFace, name)).toContain('AssetType.Note');
  });

  it('withCleanupScope excludes notes (no file to analyse)', () => {
    expect(cleanup).toMatch(/withCleanupScope[\s\S]{0,700}AssetType\.Note/);
  });
});
