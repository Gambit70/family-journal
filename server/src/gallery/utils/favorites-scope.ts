import { Expression, ExpressionBuilder, SelectQueryBuilder, SqlBool } from 'kysely';
import { AssetVisibility } from 'src/enum.js';
import { DB } from 'src/schema/index.js';
import { asUuid } from 'src/utils/database.js';
import { spaceAlbumAssetExists, spaceVisibilityGate } from 'src/utils/shared-space-album-scope.js';

/**
The Favorites screen's scope (specs/2026-10-23-mobile-search-redesign-design.md, "Scope parameters"): the caller's
favourites among their own photos, timeline + archive, and among what their timeline partners and every space they
belong to share with them, as those appear in the timeline. A browse widened with `withPartners` or
`withSharedSpaces` otherwise needs timeline visibility, because an unset visibility admits archived photos and archive
is the owner's private state. A favourites request may leave it unset: {@link withOwnArchiveOnly} then admits an
archived photo only when the caller owns it.
*/
export const isFavoritesAcrossScope = (dto: { isFavorite?: boolean; visibility?: AssetVisibility }) =>
  dto.isFavorite === true && dto.visibility === undefined;

type WidenedTimeline = {
  visibility?: AssetVisibility;
  withPartners?: boolean;
  withSharedSpaces?: boolean;
  authUserId?: string;
};

/**
Favorites alignment (owner, 2026-12-21): the Favorites screen is the hearts the caller placed on
memories **in the albums they can access** — and nothing else. This is that album membership: the
asset sits in at least one album the caller can open, either

- the album is shared with the caller directly (`album_user`, any role — the owner has a row too), or
- the album is linked into a shared space the caller belongs to (`spaceAlbumAssetExists` over the
  caller's member spaces), for assets that space may expose at all (`spaceVisibilityGate`: Archive /
  Timeline — Hidden and Locked stay owner-private). Space contributions (`album_space_asset`) reach
  the same way: `spaceAlbumAssetExists` unions both album membership tables.

Mirrors `AlbumRepository.getByAssetId` (the "Contained in" list) — the album-access predicate the
album UI itself answers with. Correlates on the outer `asset` row; a soft-deleted album never counts.
*/
export function inAccessibleAlbum(eb: ExpressionBuilder<DB, keyof DB>, viewerId: string): Expression<SqlBool> {
  const sharedDirectly = eb.exists(
    eb
      .selectFrom('album_asset')
      .innerJoin('album', (join) =>
        join.onRef('album.id', '=', 'album_asset.albumId').on('album.deletedAt', 'is', null),
      )
      .whereRef('album_asset.assetId', '=', 'asset.id')
      .where((e) =>
        e.exists(
          e
            .selectFrom('album_user')
            .select(e.lit(1).as('exists'))
            .whereRef('album_user.albumId', '=', 'album.id')
            .where('album_user.userId', '=', asUuid(viewerId)),
        ),
      ),
  );

  const viaSpace = eb.and([
    spaceVisibilityGate(eb),
    spaceAlbumAssetExists(eb, {
      correlateAssetId: 'asset.id',
      scope: { memberUserId: viewerId },
      albumTimelineGate: 'none',
    }),
  ]);

  return eb.or([sharedDirectly, viaSpace]);
}

/**
 * The album-membership arm of a SEARCH universe (owner, 2026-12-25): the albums the viewer can open,
 * at the visibilities an album actually shows — Timeline and Archive. Hidden and Locked stay the
 * owner's private state, exactly as on the album grid; the viewer's OWN photos come in through the
 * ownership arm whatever their visibility, so nothing of the caller's is lost by this gate.
 */
export function inAccessibleAlbumTimeline(
  eb: ExpressionBuilder<DB, keyof DB>,
  viewerId: string,
): Expression<SqlBool> {
  return eb.and([
    inAccessibleAlbum(eb, viewerId),
    eb('asset.visibility', 'in', [AssetVisibility.Timeline, AssetVisibility.Archive]),
  ]);
}

/**
The timeline-bucket half of {@link isFavoritesAcrossScope}: on a widened browse with visibility unset (which the
services accept only for favourites), an archived photo comes in only when it is the caller's own. Keyed on the
widening flags, not on `isFavorite`, so a facet that drops its own favourite filter still keeps the gate.
*/
export function withOwnArchiveOnly<O>(
  qb: SelectQueryBuilder<DB, 'asset', O>,
  options: WidenedTimeline,
): SelectQueryBuilder<DB, 'asset', O> {
  if (options.visibility !== undefined || !(options.withPartners || options.withSharedSpaces)) {
    return qb;
  }
  return qb.where((eb) =>
    eb.or([
      eb('asset.visibility', '!=', AssetVisibility.Archive),
      ...(options.authUserId ? [eb('asset.ownerId', '=', asUuid(options.authUserId))] : []),
    ]),
  );
}
