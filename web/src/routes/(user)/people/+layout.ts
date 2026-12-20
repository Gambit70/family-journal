import { Route } from '#lib/route.ts';
import { redirect } from '@sveltejs/kit';

// Album-scoped navigation (2026-12-21): Immich's face people are dropped (album people replace them); old links and bookmarks land on the album list instead.
// A `function` declaration (not a bare redirect arrow) on purpose: TS infers the arrow as
// `() => never`, and a `never` layout data type collapses every nested route's page data with it;
// a function declaration returns `void`.
export function load() {
  redirect(307, Route.albums());
}
