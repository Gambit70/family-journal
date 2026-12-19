import ViewerCaption from '#lib/gallery/asset-viewer/ViewerCaption.svelte';
import type { AssetResponseDto } from '@immich/sdk';
import { expect } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

const asset = (description?: string) =>
  ({ id: 'asset-1', exifInfo: description === undefined ? undefined : { description } }) as unknown as AssetResponseDto;

describe('ViewerCaption', () => {
  it('shows the caption as plain text under the photo', async () => {
    await render(ViewerCaption, { asset: asset('Gemma got a treat on the way to school') });

    await expect
      .element(page.getByTestId('viewer-caption'))
      .toHaveTextContent('Gemma got a treat on the way to school');
  });

  it('keeps paragraph breaks', async () => {
    await render(ViewerCaption, { asset: asset('First line\n\nSecond line') });

    expect(page.getByTestId('viewer-caption').element().textContent).toBe('First line\n\nSecond line');
    expect(page.getByTestId('viewer-caption').element().className).toContain('whitespace-pre-wrap');
  });

  it('renders nothing when the memory has no caption', async () => {
    await render(ViewerCaption, { asset: asset(undefined) });
    expect(page.getByTestId('viewer-caption').elements()).toHaveLength(0);

    await render(ViewerCaption, { asset: asset('   ') });
    expect(page.getByTestId('viewer-caption').elements()).toHaveLength(0);
  });
});
