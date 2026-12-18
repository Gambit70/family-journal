import { getAlbumInfoQuery } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { Route } from '#lib/route.ts';
import { authenticate } from '#lib/utils/auth.ts';
import { isHttpError } from '@immich/sdk';
import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export const load = (async ({ params, url }) => {
  await authenticate(url);

  let title = '';
  try {
    const album = await queryClient.query({ ...getAlbumInfoQuery(params.albumId), staleTime: 0 });
    title = album.albumName;
  } catch (error) {
    // A remembered album can be gone, or belong to a different account on this browser — the server
    // says so with a 4xx. ONLY that goes back to the albums list (Phase E): a request that failed
    // for any other reason, or was cut short mid-navigation, must not turn "back to the calendar"
    // into a landing on the albums list. Rethrow so the page's own error is the one shown.
    if (isHttpError(error) && [400, 403, 404].includes(error.status)) {
      redirect(307, Route.albums());
    }
    throw error;
  }

  return {
    meta: {
      title,
    },
  };
}) satisfies PageLoad;
