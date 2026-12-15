import { getAlbumInfoQuery } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { Route } from '#lib/route.ts';
import { authenticate } from '#lib/utils/auth.ts';
import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export const load = (async ({ params, url }) => {
  await authenticate(url);

  let title = '';
  try {
    const album = await queryClient.query({ ...getAlbumInfoQuery(params.albumId), staleTime: 0 });
    title = album.albumName;
  } catch {
    // A remembered album can be gone, or belong to a different account on this browser.
    redirect(307, Route.albums());
  }

  return {
    meta: {
      title,
    },
  };
}) satisfies PageLoad;
