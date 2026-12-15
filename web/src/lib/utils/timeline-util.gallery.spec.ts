import { NOTE_CARD_RATIO, toTimelineAsset } from '#lib/utils/timeline-util.ts';
import { AssetTypeEnum, AssetVisibility, type AssetResponseDto } from '@immich/sdk';
import { describe, expect, it } from 'vitest';

// Gallery-fork: a NOTE asset is text alone — neither an image nor a video, with a fixed card ratio.
const asset = (overrides: Partial<AssetResponseDto>): AssetResponseDto =>
  ({
    id: 'asset-1',
    ownerId: 'owner-1',
    type: AssetTypeEnum.Image,
    thumbhash: null,
    visibility: AssetVisibility.Timeline,
    isFavorite: false,
    isTrashed: false,
    fileCreatedAt: '2026-09-17T12:00:00.000Z',
    localDateTime: '2026-09-17T12:00:00.000Z',
    createdAt: '2026-09-17T12:00:00.000Z',
    ...overrides,
  }) as AssetResponseDto;

describe('toTimelineAsset — notes', () => {
  it('marks a NOTE asset as a note, neither image nor video', () => {
    const result = toTimelineAsset(asset({ type: AssetTypeEnum.Note }));

    expect(result.isNote).toBe(true);
    expect(result.isImage).toBe(false);
    expect(result.isVideo).toBe(false);
  });

  it('gives a note the fixed 4:3 card ratio, since it has no dimensions', () => {
    const result = toTimelineAsset(asset({ type: AssetTypeEnum.Note }));

    expect(result.ratio).toBeCloseTo(NOTE_CARD_RATIO);
  });

  it('leaves a photo as an image with its own ratio', () => {
    const result = toTimelineAsset(asset({ type: AssetTypeEnum.Image, width: 1600, height: 900 }));

    expect(result.isNote).toBe(false);
    expect(result.isImage).toBe(true);
    expect(result.ratio).toBeCloseTo(1600 / 900);
  });
});
