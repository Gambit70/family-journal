import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
import { getAssetRatio } from '#lib/utils/asset-utils.ts';
import { isTimelineAsset, isTimelineAssets } from '#lib/utils/timeline-util.ts';
import { TUNABLES } from '#lib/utils/tunables.ts';
import { JustifiedLayout, type LayoutOptions } from '@immich/justified-layout-wasm';
import type { AssetResponseDto } from '@immich/sdk';
import createJustifiedLayout from 'justified-layout';

const useWasm = TUNABLES.LAYOUT.WASM;

export type CommonJustifiedLayout = {
  containerWidth: number;
  containerHeight: number;
  getTop(boxIdx: number): number;
  getLeft(boxIdx: number): number;
  getWidth(boxIdx: number): number;
  getHeight(boxIdx: number): number;
  getPosition(boxIdx: number): { top: number; left: number; width: number; height: number };
};

export type CommonLayoutOptions = {
  rowHeight: number;
  rowWidth: number;
  spacing: number;
  heightTolerance: number;
  /** Same-size square boxes instead of justified rows (the day view). `rowHeight` is then the preferred box size. */
  uniform?: boolean;
};

export function getJustifiedLayoutFromAssets(
  assets: TimelineAsset[] | AssetResponseDto[],
  options: CommonLayoutOptions,
): CommonJustifiedLayout {
  if (useWasm) {
    return isTimelineAssets(assets) ? wasmLayoutFromTimeline(assets, options) : wasmLayoutFromDto(assets, options);
  }
  return justifiedLayout(assets, options);
}

function wasmLayoutFromTimeline(assets: TimelineAsset[], options: LayoutOptions) {
  const aspectRatios = new Float32Array(assets.length);
  for (let i = 0; i < assets.length; i++) {
    aspectRatios[i] = assets[i].ratio;
  }
  return new JustifiedLayout(aspectRatios, options);
}

function wasmLayoutFromDto(assets: AssetResponseDto[], options: LayoutOptions) {
  const aspectRatios = new Float32Array(assets.length);
  for (let i = 0; i < assets.length; i++) {
    aspectRatios[i] = getAssetRatio(assets[i]) ?? 1;
  }
  return new JustifiedLayout(aspectRatios, options);
}

type Geometry = ReturnType<typeof createJustifiedLayout>;
class Adapter {
  result;
  width;
  constructor(result: Geometry) {
    this.result = result;
    this.width = 0;
    for (const box of this.result.boxes) {
      if (box.top === 0) {
        this.width = box.left + box.width;
      } else {
        break;
      }
    }
  }

  get containerWidth() {
    return this.width;
  }

  get containerHeight() {
    return this.result.containerHeight;
  }

  getTop(boxIdx: number) {
    return this.result.boxes[boxIdx]?.top;
  }

  getLeft(boxIdx: number) {
    return this.result.boxes[boxIdx]?.left;
  }

  getWidth(boxIdx: number) {
    return this.result.boxes[boxIdx]?.width;
  }

  getHeight(boxIdx: number) {
    return this.result.boxes[boxIdx]?.height;
  }

  getPosition(boxIdx: number) {
    const box = this.result.boxes[boxIdx];
    return { top: box.top, left: box.left, width: box.width, height: box.height };
  }
}

export function justifiedLayout(assets: (TimelineAsset | AssetResponseDto)[], options: CommonLayoutOptions) {
  const adapter = {
    targetRowHeight: options.rowHeight,
    containerWidth: options.rowWidth,
    boxSpacing: options.spacing,
    targetRowHeightTolerange: options.heightTolerance,
    containerPadding: 0,
  };

  const result = createJustifiedLayout(
    assets.map((asset) => (isTimelineAsset(asset) ? asset.ratio : (getAssetRatio(asset) ?? 1))),
    adapter,
  );
  return new Adapter(result);
}

/**
 * Uniform day view (owner, 2026-12-21): the day's memories as same-size square boxes — one grid
 * per day, like the calendar's square day cells — instead of justified rows of mixed sizes.
 *
 * The box size comes from the row: as many boxes as fit at `rowHeight` (the preferred size), then
 * the boxes grow to fill the row width exactly, so the last column lines up with the timeline's
 * right edge. The result has the same shape as the justified layouts, so the rest of the timeline
 * (virtualization, selection, the viewer) keeps working unchanged.
 */
export function getUniformGridLayout(assetCount: number, options: CommonLayoutOptions): CommonJustifiedLayout {
  const spacing = options.spacing;
  const rowWidth = Math.max(1, Math.floor(options.rowWidth));
  const preferredSize = Math.max(1, Math.floor(options.rowHeight));
  const columns = Math.max(1, Math.floor((rowWidth + spacing) / (preferredSize + spacing)));
  const size = Math.max(1, Math.floor((rowWidth - spacing * (columns - 1)) / columns));
  const rows = Math.max(1, Math.ceil(assetCount / columns));

  const getPosition = (boxIdx: number) => ({
    top: Math.floor(boxIdx / columns) * (size + spacing),
    left: (boxIdx % columns) * (size + spacing),
    width: size,
    height: size,
  });

  return {
    containerWidth: rowWidth,
    containerHeight: assetCount === 0 ? 0 : rows * size + (rows - 1) * spacing,
    getTop: (boxIdx) => getPosition(boxIdx).top,
    getLeft: (boxIdx) => getPosition(boxIdx).left,
    getWidth: () => size,
    getHeight: () => size,
    getPosition,
  };
}

export type CommonPosition = {
  top: number;
  left: number;
  width: number;
  height: number;
};
