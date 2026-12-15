import { Route } from '#lib/route.ts';

/**
 * The album the app reopens on.
 *
 * Kept in localStorage rather than on the account: the landing target is per device, and the root
 * route's load has to read it before any query runs. A stale or no-longer-reachable album id is
 * handled by the calendar route, which falls back to the album list when the album cannot load.
 */
const STORAGE_KEY = 'family-journal.last-album';

export const rememberLastAlbum = (albumId: string) => {
  try {
    localStorage.setItem(STORAGE_KEY, albumId);
  } catch {
    // Private mode, quota — remembering the album is best-effort.
  }
};

export const getLastAlbumId = (): string | undefined => {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
};

/** Where the app opens: the last album's calendar, or the album list when none is remembered. */
export const landingRoute = (): string => {
  const albumId = getLastAlbumId();
  return albumId ? Route.albumCalendar({ id: albumId }) : Route.albums();
};
