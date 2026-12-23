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
// day's grid when that day still has other photos; when the day has nothing left, the month the day was
// opened from (a day opened from the calendar returns to the calendar), else the album itself. The viewer
// goes there BEFORE the delete is sent, so the page never has to render the photo that is being deleted
// (moving to the next photo / closing onto the deleted id did exactly that, and on the phone it surfaced
// as SvelteKit's "Error - Something went wrong / Internal Error" card).
export const albumDeleteDestination = ({
  albumId,
  day,
  hasOtherAssetsThatDay,
  calendarMonth,
}: AlbumDeleteDestinationInput): string => {
  if (hasOtherAssetsThatDay && day) {
    return Route.albumDay({ id: albumId, day, month: calendarMonth });
  }

  // Nothing left that day: back to the calendar month a calendar day came from, else the album's photos.
  return calendarMonth ? Route.albumCalendar({ id: albumId, month: calendarMonth }) : Route.viewAlbum({ id: albumId });
};
