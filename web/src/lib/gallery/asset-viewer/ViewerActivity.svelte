<script lang="ts">
  import { shortcut } from '#lib/actions/shortcut.ts';
  import UserAvatar from '#lib/components/shared-components/UserAvatar.svelte';
  import { activityManager } from '#lib/managers/activity-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { locale } from '#lib/stores/preferences.store.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import {
    AlbumUserRole,
    ReactionType,
    type ActivityResponseDto,
    type AlbumResponseDto,
    type AssetResponseDto,
  } from '@immich/sdk';
  import { Icon, IconButton, Text, Textarea } from '@immich/ui';
  import { mdiCommentOutline, mdiHeart, mdiHeartOutline, mdiSend, mdiTrashCanOutline } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { t } from 'svelte-i18n';
  import { fromAction } from 'svelte/attachments';

  // Love and comments under the photo (2026-12-19). Owner: "you have to know to open something to find
  // the thing you want to do — in Tinybeans there is a speech-bubble button and a love-heart button
  // under the picture." So the buttons are always visible under the photo when the viewer is on an
  // album (however many people the album has), and the speech bubble opens the thread inline under
  // the photo instead of Immich's right-hand side panel. The data is Immich's activity feature:
  // AssetViewer calls `activityManager.init(album.id, asset.id)`, so the manager holds the comments,
  // the love count and whether this user loved the memory. Flat, oldest first; deleting is the
  // author's or an album owner's (the server enforces the same).
  interface Props {
    album: AlbumResponseDto;
    asset: AssetResponseDto;
  }

  let { album, asset }: Props = $props();

  let open = $state(false);
  let draft = $state('');
  let sending = $state(false);

  const liked = $derived(!!activityManager.isLiked);
  const comments = $derived(activityManager.activities.filter((activity) => activity.type === ReactionType.Comment));
  const currentUserId = $derived(authManager.authenticated ? authManager.user.id : undefined);
  const isAlbumOwner = $derived(
    album.albumUsers.some(({ role, user }) => role === AlbumUserRole.Owner && user.id === currentUserId),
  );

  const canDelete = (comment: ActivityResponseDto) => comment.user.id === currentUserId || isAlbumOwner;

  const timeAgo = (createdAt: string) => DateTime.fromISO(createdAt, { locale: $locale }).toRelative() ?? '';

  const toggleLove = async () => {
    try {
      await activityManager.toggleLike();
    } catch (error) {
      handleError(error, $t('errors.unable_to_change_favorite'));
    }
  };

  const send = async () => {
    const comment = draft.trim();
    if (!comment || sending) {
      return;
    }
    sending = true;
    try {
      await activityManager.addActivity({ albumId: album.id, assetId: asset.id, type: ReactionType.Comment, comment });
      draft = '';
    } catch (error) {
      handleError(error, $t('errors.unable_to_add_comment'));
    } finally {
      sending = false;
    }
  };

  const remove = async (comment: ActivityResponseDto) => {
    try {
      await activityManager.deleteActivity(comment);
    } catch (error) {
      handleError(error, $t('errors.unable_to_remove_reaction'));
    }
  };
</script>

<div class="shrink-0 bg-black pb-3" data-testid="viewer-activity">
  <div class="flex items-center justify-center gap-2 pt-1" data-testid="viewer-activity-bar">
    <button
      type="button"
      class="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium transition hover:bg-white/10 {liked
        ? 'text-rose-400'
        : 'text-white'}"
      aria-label={liked ? $t('viewer_unlove_memory') : $t('viewer_love_memory')}
      aria-pressed={liked}
      onclick={() => void toggleLove()}
      data-testid="viewer-love"
    >
      <Icon icon={liked ? mdiHeart : mdiHeartOutline} size="22" />
      {#if activityManager.likeCount > 0}
        <span data-testid="viewer-love-count">{activityManager.likeCount.toLocaleString($locale)}</span>
      {/if}
    </button>
    <button
      type="button"
      class="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-white transition hover:bg-white/10"
      aria-label={$t('viewer_comments')}
      aria-expanded={open}
      onclick={() => (open = !open)}
      data-testid="viewer-comments-toggle"
    >
      <Icon icon={mdiCommentOutline} size="22" />
      {#if activityManager.commentCount > 0}
        <span data-testid="viewer-comment-count">{activityManager.commentCount.toLocaleString($locale)}</span>
      {/if}
    </button>
  </div>

  {#if open}
    <div class="mx-auto mt-1 w-full max-w-2xl px-4" data-testid="viewer-comments">
      <div class="flex max-h-[34vh] flex-col gap-2 overflow-y-auto" data-testid="viewer-comments-list">
        {#each comments as comment (comment.id)}
          <div class="flex items-start gap-2 rounded-lg bg-white/10 p-2 text-white" data-testid="viewer-comment">
            <UserAvatar user={comment.user} size="sm" noTitle />
            <div class="min-w-0 flex-1">
              <p class="text-xs text-white/70" data-testid="viewer-comment-meta">
                {comment.user.name} · {timeAgo(comment.createdAt)}
              </p>
              <p class="text-sm leading-snug break-words whitespace-pre-wrap" data-testid="viewer-comment-text">
                {comment.comment}
              </p>
            </div>
            {#if canDelete(comment)}
              <IconButton
                icon={mdiTrashCanOutline}
                size="small"
                shape="round"
                variant="ghost"
                color="secondary"
                aria-label={$t('remove')}
                onclick={() => void remove(comment)}
                data-testid="viewer-comment-remove"
              />
            {/if}
          </div>
        {/each}
        {#if comments.length === 0}
          <Text size="small" class="py-1 text-center text-white/60" data-testid="viewer-comments-empty">
            {$t('viewer_comments_empty')}
          </Text>
        {/if}
      </div>

      <div class="mt-2 flex items-end gap-2">
        <Textarea
          bind:value={draft}
          rows={1}
          grow
          placeholder={$t('viewer_comment_placeholder')}
          aria-label={$t('viewer_comment_placeholder')}
          class="min-h-10"
          data-testid="viewer-comment-input"
          {@attach fromAction(shortcut, () => ({
            shortcut: { key: 'Enter' },
            onShortcut: () => void send(),
          }))}
        />
        <IconButton
          icon={mdiSend}
          shape="round"
          variant="ghost"
          color="primary"
          aria-label={$t('send_message')}
          disabled={sending || !draft.trim()}
          onclick={() => void send()}
          data-testid="viewer-comment-send"
        />
      </div>
    </div>
  {/if}
</div>
