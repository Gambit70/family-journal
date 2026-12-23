import { authenticate } from '#lib/utils/auth.ts';
import { getAssetInfoFromParam, isSharedLinkRoute } from '#lib/utils/navigation.ts';
import type { AssetResponseDto } from '@immich/sdk';
import type { LayoutLoad } from './$types';

export const load = (async ({ url, params, route }) => {
  await authenticate(url, { public: isSharedLinkRoute(route.id) });

  // Gallery (2026-12-23): an asset id that no longer exists — the photo was just deleted, the link is stale —
  // must not throw out of this load: SvelteKit would replace the whole page with "Error - Something went
  // wrong / Internal Error". No asset means no viewer, which is what a dead id should do.
  let asset: AssetResponseDto | undefined;
  try {
    asset = await getAssetInfoFromParam(params);
  } catch (error) {
    console.warn(`Could not load the asset for ${url.pathname}:`, error);
  }

  return {
    asset,
  };
}) satisfies LayoutLoad;
