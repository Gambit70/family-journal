import { Route } from '#lib/route.ts';
import { redirect } from '@sveltejs/kit';

// Album-scoped navigation (2026-12-21): the personal timeline is dropped from the UI; old links and bookmarks land on the album list instead.
// A `function` declaration (not a bare redirect arrow) on purpose: TS infers the arrow as
// `() => never`, and a `never` layout data type collapses every nested route's page data with it;
// a function declaration returns `void`.
export function load() {
  redirect(307, Route.albums());
}
