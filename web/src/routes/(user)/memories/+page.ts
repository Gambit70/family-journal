import { memoryManager } from '#lib/managers/memory-manager.svelte.ts';
import { getAllAlbumsQuery } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { authenticate } from '#lib/utils/auth.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import type { PageLoad } from './$types';

export const load = (async ({ url }) => {
  const user = await authenticate(url);
  const $t = await getFormatter();

  // Gallery fork (owner, 2026-12-28, album memories D): the Memories screen is one section per album in
  // album-list order, so the album list is preloaded with the same query the Albums page uses.
  await Promise.all([memoryManager.applyPreferences(), queryClient.query({ ...getAllAlbumsQuery(), staleTime: 0 })]);

  return {
    user,
    meta: {
      title: $t('memories'),
    },
  };
}) satisfies PageLoad;
