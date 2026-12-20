import { invalidateAlbum } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import {
  getAdminAlbums,
  getAdminUserAlbums,
  removeAdminUserAlbum,
  setAdminUserAlbum,
  type AlbumUserRole,
} from '@immich/sdk';
import { queryOptions } from '@tanstack/svelte-query';

// Admin album access (2026-12-20): the album list on the admin user record. These are the same
// `album_user` rows the album's own Options dialog edits — the two views always agree.

export const adminUserAlbumsQueryKey = (userId: string) => ['user-admin', userId, 'albums'];

/** Every live album with this user's role, or null where the user has no access. */
export const getAdminUserAlbumsQuery = (userId: string) =>
  queryOptions({
    queryKey: adminUserAlbumsQueryKey(userId),
    queryFn: ({ signal }) => getAdminUserAlbums({ id: userId }, { signal }),
    staleTime: 0,
  });

/** Every live album, for the picker on the Create user form. */
export const getAdminAlbumsQuery = () =>
  queryOptions({
    queryKey: ['admin-albums'],
    queryFn: ({ signal }) => getAdminAlbums({ signal }),
    staleTime: 0,
  });

/** After a change: re-read the record's list and the album itself (its albumUsers changed). */
export const invalidateAdminUserAlbums = (userId: string, albumId: string) =>
  Promise.all([queryClient.invalidateQueries({ queryKey: adminUserAlbumsQueryKey(userId) }), invalidateAlbum(albumId)]);

/** Give the user access to the album with the role (Editor by default), or change the role they have. */
export const setAdminUserAlbumRole = (userId: string, albumId: string, role?: AlbumUserRole) =>
  setAdminUserAlbum({ id: userId, albumId, setAdminUserAlbumDto: { role } });

/** Remove the user's access to the album. The album's last owner cannot be removed (server refuses). */
export const removeAdminUserAlbumAccess = (userId: string, albumId: string) =>
  removeAdminUserAlbum({ id: userId, albumId });
