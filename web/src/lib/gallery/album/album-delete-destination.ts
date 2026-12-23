import { Route } from '#lib/route.ts';

export interface AlbumDeleteDestinationInput {
  albumId: string;
  /** `YYYY-MM-DD` of the timeline day the photo sat in, when the timeline still knew it. */
  day?: string;
  /** True when that day had at least one other photo besides the one being deleted. */
  hasOtherAssetsThatDay: boolean;
  /** `YYYY-MM` when the viewer was opened from the album calendar (`calendar=YYYY-MM` in the URL). */
  calendarMonth?: string;
}

// Gallery (owner, 2026-12-24): where the viewer leaves to when a photo is deleted from an album — the
// day's grid when that day still has other photos, otherwise the album itself. The viewer goes there
// BEFORE the delete is sent, so the page never has to render the photo that is being deleted (moving to
// the next photo / closing onto the deleted id did exactly that, and on the phone it surfaced as
// SvelteKit's "Error - Something went wrong / Internal Error" card).
export const albumDeleteDestination = ({
  albumId,
  day,
  hasOtherAssetsThatDay,
  calendarMonth,
}: AlbumDeleteDestinationInput): string =>
  hasOtherAssetsThatDay && day
    ? Route.albumDay({ id: albumId, day, month: calendarMonth })
    : Route.viewAlbum({ id: albumId });
