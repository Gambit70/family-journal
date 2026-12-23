import { albumDeleteDestination } from './album-delete-destination';

// Gallery (owner, 2026-12-24): deleting a photo from an album leaves the viewer on the day's grid when
// that day has other photos left, otherwise on the album.
describe('albumDeleteDestination', () => {
  it('leaves to the day grid when the day has other photos', () => {
    expect(albumDeleteDestination({ albumId: 'album-1', day: '2026-12-23', hasOtherAssetsThatDay: true })).toBe(
      '/albums/album-1?from=2026-12-23&to=2026-12-23',
    );
  });

  it('leaves to the album when the deleted photo was the only one that day', () => {
    expect(albumDeleteDestination({ albumId: 'album-1', day: '2026-12-23', hasOtherAssetsThatDay: false })).toBe(
      '/albums/album-1',
    );
  });

  it('leaves to the album when the day is unknown', () => {
    expect(albumDeleteDestination({ albumId: 'album-1', hasOtherAssetsThatDay: true })).toBe('/albums/album-1');
  });

  it('keeps the calendar month of a day that was opened from the calendar', () => {
    expect(
      albumDeleteDestination({
        albumId: 'album-1',
        day: '2026-12-23',
        hasOtherAssetsThatDay: true,
        calendarMonth: '2026-12',
      }),
    ).toBe('/albums/album-1?from=2026-12-23&to=2026-12-23&calendar=2026-12');
  });
});
