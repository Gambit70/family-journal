import { scaleToCover, scaleToFit } from '#lib/utils/container-utils.ts';
import { getUniformGridLayout } from '#lib/utils/layout-utils.ts';

describe('scaleToFit', () => {
  const tests = [
    {
      name: 'landscape image in square container',
      dimensions: { width: 2000, height: 1000 },
      container: { width: 500, height: 500 },
      expected: { width: 500, height: 250 },
    },
    {
      name: 'portrait image in square container',
      dimensions: { width: 1000, height: 2000 },
      container: { width: 500, height: 500 },
      expected: { width: 250, height: 500 },
    },
    {
      name: 'square image in square container',
      dimensions: { width: 1000, height: 1000 },
      container: { width: 500, height: 500 },
      expected: { width: 500, height: 500 },
    },
    {
      name: 'landscape image in landscape container',
      dimensions: { width: 1600, height: 900 },
      container: { width: 800, height: 600 },
      expected: { width: 800, height: 450 },
    },
    {
      name: 'portrait image in portrait container',
      dimensions: { width: 900, height: 1600 },
      container: { width: 600, height: 800 },
      expected: { width: 450, height: 800 },
    },
    {
      name: 'image matches container exactly',
      dimensions: { width: 500, height: 300 },
      container: { width: 500, height: 300 },
      expected: { width: 500, height: 300 },
    },
    {
      name: 'image smaller than container scales up',
      dimensions: { width: 100, height: 50 },
      container: { width: 400, height: 400 },
      expected: { width: 400, height: 200 },
    },
  ];

  for (const { name, dimensions, container, expected } of tests) {
    it(`should handle ${name}`, () => {
      expect(scaleToFit(dimensions, container)).toEqual(expected);
    });
  }

  const unmeasurable = [
    { name: 'zero width and height', dimensions: { width: 0, height: 0 } },
    { name: 'zero width', dimensions: { width: 0, height: 1000 } },
    { name: 'zero height', dimensions: { width: 1000, height: 0 } },
  ];

  for (const { name, dimensions } of unmeasurable) {
    it(`should return an empty size for ${name}`, () => {
      expect(scaleToFit(dimensions, { width: 500, height: 500 })).toEqual({ width: 0, height: 0 });
      expect(scaleToCover(dimensions, { width: 500, height: 500 })).toEqual({ width: 0, height: 0 });
    });
  }
});

describe('getUniformGridLayout', () => {
  // The uniform day view: same-size square boxes, as many per row as fit at the preferred size,
  // grown to fill the row width exactly.
  const desktop = { rowHeight: 235, rowWidth: 1000, spacing: 2, heightTolerance: 0.5, uniform: true };

  it('lays out every asset as the same-size square box', () => {
    const layout = getUniformGridLayout(5, desktop);

    const positions = [0, 1, 2, 3, 4].map((index) => layout.getPosition(index));
    for (const position of positions) {
      expect(position.width).toBe(position.height);
      expect(position.width).toBe(248);
    }
  });

  it('fills four boxes per row and starts the next row below the first', () => {
    const layout = getUniformGridLayout(5, desktop);

    expect(layout.getPosition(0)).toEqual({ top: 0, left: 0, width: 248, height: 248 });
    expect(layout.getPosition(3)).toEqual({ top: 0, left: 750, width: 248, height: 248 });
    expect(layout.getPosition(4)).toEqual({ top: 250, left: 0, width: 248, height: 248 });
    expect(layout.containerWidth).toBe(1000);
    expect(layout.containerHeight).toBe(498);
  });

  it('keeps every box inside the row width', () => {
    const layout = getUniformGridLayout(12, desktop);

    for (let index = 0; index < 12; index++) {
      const { left, width } = layout.getPosition(index);
      expect(left + width).toBeLessThanOrEqual(layout.containerWidth);
    }
  });

  it('takes one row for a single full row of assets', () => {
    expect(getUniformGridLayout(4, desktop).containerHeight).toBe(248);
  });

  it('drops to a single column when the row is narrower than the preferred size', () => {
    const layout = getUniformGridLayout(2, { ...desktop, rowWidth: 50, rowHeight: 100 });

    expect(layout.getPosition(0)).toEqual({ top: 0, left: 0, width: 50, height: 50 });
    expect(layout.getPosition(1)).toEqual({ top: 52, left: 0, width: 50, height: 50 });
    expect(layout.containerHeight).toBe(102);
  });

  it('reports no height for an empty day', () => {
    const layout = getUniformGridLayout(0, desktop);

    expect(layout.containerHeight).toBe(0);
    expect(layout.containerWidth).toBe(1000);
  });

  it('uses the phone row height for a phone-width row', () => {
    const layout = getUniformGridLayout(4, { ...desktop, rowWidth: 390, rowHeight: 100 });

    // floor((390 + 2) / (100 + 2)) = 3 columns, (390 - 2 * 2) / 3 = 128 per box.
    expect(layout.getPosition(0)).toEqual({ top: 0, left: 0, width: 128, height: 128 });
    expect(layout.getPosition(3)).toEqual({ top: 130, left: 0, width: 128, height: 128 });
    expect(layout.containerHeight).toBe(258);
  });
});
