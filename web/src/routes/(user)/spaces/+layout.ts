import { Route } from '#lib/route.ts';
import { redirect } from '@sveltejs/kit';

// Album-scoped navigation (2026-12-21): shared spaces are dropped; old links and bookmarks land on
// the album list instead. A `function` declaration (not `const load = () => redirect(...)`) on
// purpose: TS infers a bare redirect arrow as `() => never`, and a `never` layout data type
// collapses every nested route's page data with it. A function declaration returns `void`.
export function load() {
  redirect(307, Route.albums());
}
