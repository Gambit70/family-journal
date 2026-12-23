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

  const callLoad = (url: URL, params: Record<string, string> = {}, routeId = '/(user)/photos/[[assetId=id]]') =>
    load({ url, params, route: { id: routeId } } as never);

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

  // Gallery (owner, 2026-12-24): a trashed asset still answers 200, so a reload of the URL a photo was
  // deleted at would reopen the viewer on the trashed photo. Outside the trash it is no asset at all.
  it('returns no asset for a photo that is in the trash', async () => {
    getAssetInfoFromParam.mockResolvedValue({ id: 'trashed-1', isTrashed: true });

    await expect(
      callLoad(new URL('https://gallery.test/albums/a/photos/trashed-1'), { assetId: 'trashed-1' }),
    ).resolves.toEqual({ asset: undefined });
  });

  it('still returns a trashed asset on the trash route', async () => {
    const asset = { id: 'trashed-1', isTrashed: true };
    getAssetInfoFromParam.mockResolvedValue(asset);

    await expect(
      callLoad(
        new URL('https://gallery.test/trash/photos/trashed-1'),
        { assetId: 'trashed-1' },
        '/(user)/trash/[[photos=photos]]/[[assetId=id]]',
      ),
    ).resolves.toEqual({ asset });
  });

  it('returns an asset that is not in the trash as before', async () => {
    const asset = { id: 'asset-2', isTrashed: false };
    getAssetInfoFromParam.mockResolvedValue(asset);

    await expect(callLoad(new URL('https://gallery.test/photos/asset-2'), { assetId: 'asset-2' })).resolves.toEqual({
      asset,
    });
  });
});
