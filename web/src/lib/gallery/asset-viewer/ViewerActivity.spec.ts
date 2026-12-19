import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import type { ActivityResponseDto, AlbumResponseDto, AssetResponseDto } from '@immich/sdk';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

// Loaded after the sdk mock (browser mode: static imports would link these to the real SDK before the
// mock is registered — same pattern as TagPeopleModal.spec.ts).
let ViewerActivity: typeof import('./ViewerActivity.svelte').default;
let activityManager: (typeof import('#lib/managers/activity-manager.svelte.ts'))['activityManager'];
let authManager: (typeof import('#lib/managers/auth-manager.svelte.ts'))['authManager'];
let factory: (typeof import('#test/unit/factories.ts'))['factory'];
beforeAll(async () => {
  ViewerActivity = (await import('./ViewerActivity.svelte')).default;
  ({ activityManager } = await import('#lib/managers/activity-manager.svelte.ts'));
  ({ authManager } = await import('#lib/managers/auth-manager.svelte.ts'));
  ({ factory } = await import('#test/unit/factories.ts'));
});

const ALBUM = 'album-1';
const me = { id: 'user-me', name: 'Me', email: 'me@example.test' };
const nana = { id: 'user-nana', name: 'Nana', email: 'nana@example.test' };
const aunty = { id: 'user-aunty', name: 'Aunty', email: 'aunty@example.test' };

const user = (base: { id: string; name: string; email: string }) => ({
  ...base,
  avatarColor: 'primary',
  profileImagePath: '',
  profileChangedAt: '2026-12-19T00:00:00.000Z',
});

const comment = (id: string, who: typeof nana, text: string, assetId: string) =>
  ({
    id,
    user: user(who),
    comment: text,
    type: 'comment',
    createdAt: '2026-12-19T09:00:00.000Z',
    assetId,
  }) as unknown as ActivityResponseDto;

const like = (id: string, who: typeof nana, assetId: string) =>
  ({
    id,
    user: user(who),
    type: 'like',
    createdAt: '2026-12-19T09:05:00.000Z',
    assetId,
  }) as unknown as ActivityResponseDto;

const albumWith = (owner = nana) =>
  ({
    id: ALBUM,
    isActivityEnabled: true,
    albumUsers: [
      { user: user(owner), role: 'owner' },
      { user: user(me), role: owner.id === me.id ? 'owner' : 'editor' },
    ],
  }) as unknown as AlbumResponseDto;

const assetWith = (id: string) => ({ id }) as unknown as AssetResponseDto;

// A fresh asset id per test: the singleton activityManager caches by albumId:assetId and reset() keeps the cache.
let seq = 0;
const start = async (options: {
  activities?: ActivityResponseDto[];
  likedByMe?: ActivityResponseDto[];
  statistics?: { comments: number; likes: number };
}) => {
  const assetId = `asset-${++seq}`;
  activityManager.reset();
  sdkMock.getActivities.mockImplementation(((request: { $type?: string }) =>
    Promise.resolve(request?.$type === 'like' ? (options.likedByMe ?? []) : (options.activities ?? []))) as never);
  sdkMock.getActivityStatistics.mockResolvedValue((options.statistics ?? { comments: 0, likes: 0 }) as never);
  await activityManager.init(ALBUM, assetId);
  return assetId;
};

describe('ViewerActivity (love and comments under the photo)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authManager.setUser(factory.user({ id: me.id, name: me.name }));
    authManager.setPreferences(factory.preferences());
    sdkMock.createActivity.mockResolvedValue(like('l-new', me, 'asset') as never);
    sdkMock.deleteActivity.mockResolvedValue(undefined as never);
  });

  it('shows the love heart and the comment button with their counts', async () => {
    const assetId = await start({
      activities: [comment('c1', nana, 'First', 'asset'), comment('c2', aunty, 'Second', 'asset')],
      statistics: { comments: 2, likes: 1 },
    });

    await renderWithTooltips(ViewerActivity, { album: albumWith(), asset: assetWith(assetId) });

    await expect.element(page.getByTestId('viewer-love')).toHaveAttribute('aria-pressed', 'false');
    await expect.element(page.getByTestId('viewer-love-count')).toHaveTextContent('1');
    await expect.element(page.getByTestId('viewer-comment-count')).toHaveTextContent('2');
    expect(page.getByTestId('viewer-comments').elements()).toHaveLength(0);
  });

  it('tapping the heart loves the memory', async () => {
    const assetId = await start({});

    await renderWithTooltips(ViewerActivity, { album: albumWith(), asset: assetWith(assetId) });
    await page.getByTestId('viewer-love').click();

    await vi.waitFor(() =>
      expect(sdkMock.createActivity).toHaveBeenCalledWith({
        activityCreateDto: { albumId: ALBUM, assetId, type: 'like' },
      }),
    );
  });

  it('the speech bubble opens the thread under the photo with the comments, oldest first', async () => {
    const assetId = await start({
      activities: [comment('c1', nana, 'First', 'asset'), comment('c2', aunty, 'Second', 'asset')],
      statistics: { comments: 2, likes: 0 },
    });

    await renderWithTooltips(ViewerActivity, { album: albumWith(), asset: assetWith(assetId) });
    await page.getByTestId('viewer-comments-toggle').click();

    await expect.element(page.getByTestId('viewer-comments')).toBeInTheDocument();
    expect(page.getByTestId('viewer-comment').elements()).toHaveLength(2);
    expect(page.getByTestId('viewer-comment-meta').nth(0).element().textContent).toContain('Nana');
    await expect.element(page.getByTestId('viewer-comment-text').nth(0)).toHaveTextContent('First');
    expect(page.getByTestId('viewer-comment-meta').nth(1).element().textContent).toContain('Aunty');
    await expect.element(page.getByTestId('viewer-comment-text').nth(1)).toHaveTextContent('Second');
  });

  it('sending a comment posts it on this memory and clears the box', async () => {
    const assetId = await start({});

    await renderWithTooltips(ViewerActivity, { album: albumWith(), asset: assetWith(assetId) });
    await page.getByTestId('viewer-comments-toggle').click();
    await expect.element(page.getByTestId('viewer-comments-empty')).toBeInTheDocument();

    await userEvent.fill(page.getByTestId('viewer-comment-input'), '  Lovely day  ');
    await page.getByTestId('viewer-comment-send').click();

    await vi.waitFor(() =>
      expect(sdkMock.createActivity).toHaveBeenCalledWith({
        activityCreateDto: { albumId: ALBUM, assetId, type: 'comment', comment: 'Lovely day' },
      }),
    );
    expect((page.getByTestId('viewer-comment-input').element() as HTMLTextAreaElement).value).toBe('');
  });

  it("offers remove on your own comment only when you are not the album's owner", async () => {
    const assetId = await start({
      activities: [comment('c-mine', me, 'Mine', 'asset'), comment('c-nana', nana, 'Theirs', 'asset')],
      statistics: { comments: 2, likes: 0 },
    });

    await renderWithTooltips(ViewerActivity, { album: albumWith(nana), asset: assetWith(assetId) });
    await page.getByTestId('viewer-comments-toggle').click();

    await expect.element(page.getByTestId('viewer-comments')).toBeInTheDocument();
    expect(page.getByTestId('viewer-comment-remove').elements()).toHaveLength(1);

    await page.getByTestId('viewer-comment-remove').click();
    await vi.waitFor(() => expect(sdkMock.deleteActivity).toHaveBeenCalledWith({ id: 'c-mine' }));
  });

  it("lets an album owner remove anyone's comment", async () => {
    const assetId = await start({
      activities: [comment('c-mine', me, 'Mine', 'asset'), comment('c-nana', nana, 'Theirs', 'asset')],
      statistics: { comments: 2, likes: 0 },
    });

    await renderWithTooltips(ViewerActivity, { album: albumWith(me), asset: assetWith(assetId) });
    await page.getByTestId('viewer-comments-toggle').click();

    await expect.element(page.getByTestId('viewer-comments')).toBeInTheDocument();
    expect(page.getByTestId('viewer-comment-remove').elements()).toHaveLength(2);
  });
});
