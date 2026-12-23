import { load } from './+layout';

const { authenticate, getAssetInfoFromParam, isSharedLinkRoute } = vi.hoisted(() => ({
  authenticate: vi.fn(),
  getAssetInfoFromParam: vi.fn(),
  isSharedLinkRoute: vi.fn(() => false),
}));

vi.mock('#lib/utils/auth.js', () => ({ authenticate }));
vi.mock('#lib/utils/navigation.js', () => ({ getAssetInfoFromParam, isSharedLinkRoute }));

// Gallery (2026-12-23): an asset id that no longer exists (the photo was just deleted, the link is stale)
// must not throw out of the (user) layout load — SvelteKit would replace the whole page with the
// "Error - Something went wrong / Internal Error" card.
describe('(user) layout load', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    isSharedLinkRoute.mockReturnValue(false);
  });

  const callLoad = (url: URL, params: Record<string, string> = {}) =>
    load({ url, params, route: { id: '/(user)/photos/[[assetId=id]]' } } as never);

  it('returns the asset the route points at', async () => {
    const asset = { id: 'asset-1' };
    getAssetInfoFromParam.mockResolvedValue(asset);

    await expect(callLoad(new URL('https://gallery.test/photos/asset-1'), { assetId: 'asset-1' })).resolves.toEqual({
      asset,
    });
    expect(getAssetInfoFromParam).toHaveBeenCalledWith({ assetId: 'asset-1' });
  });

  it('returns no asset instead of throwing when that asset is gone', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    getAssetInfoFromParam.mockRejectedValue(new Error('Asset not found'));

    await expect(callLoad(new URL('https://gallery.test/photos/gone'), { assetId: 'gone' })).resolves.toEqual({
      asset: undefined,
    });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
