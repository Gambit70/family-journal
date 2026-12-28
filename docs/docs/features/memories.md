# Memories

Gallery builds memory cards that bring old groups of photos back to the surface, on the web. Memories are generated **per album**: every album that holds at least one photo is a generation target, and each memory belongs to that album. Everyone who is a member of the album sees its memories, whatever their role in the album. The nightly **Generate memories** task creates them, and they show up in the memory lane on the day they are due.

Memories are **read-only**. There is no save, edit, hide or delete control on a memory card or in the memory viewer, and the API refuses such changes — see [API behavior](#api-behavior).

The Gallery mobile apps do not support memories. Their sync is owner-scoped — it sends only the memories whose owner (the album's first owner) is the signed-in user — so other album members see no memories on a device, and someone who stops being the first owner keeps a stale local copy until the app's data is wiped. Use the web for memories.

## Memory types

There are two memory families:

| Type            | What it shows                                                           | Title source                                        |
| --------------- | ----------------------------------------------------------------------- | --------------------------------------------------- |
| **On this day** | The album's photos taken around the same calendar day in previous years | App-generated "N years ago" title                   |
| **Rule memory** | Server-curated sets such as recent trips and month recaps               | Assembled by the app from the facts the rule stored |

Birthday memories are no longer generated. Older birthday cards stay until retention removes them, and the type has no switch.

Hidden or deleted assets are excluded from generated memories.

## Recent trip memories

Recent trip memories look for a place that stands out from your recent baseline.

The rule compares the last 30 days of location clusters with the preceding 90 days:

- Gallery first infers a likely home location from the baseline period.
- A trip candidate needs at least 7 photos across at least 2 days.
- The place must be outside the likely home country, or in a different city within the home country.
- If the home location is ambiguous, Gallery skips the rule instead of guessing.
- The same place has a 30-day cooldown so a long trip does not create repeated cards every night.

Trip memories are titled **Recent trip to City, Country** or **Recent trip to Country**. The subtitle shows the number of photos and days in the trip window.

Because a trip surfaces at most once per place every 30 days, the card stays in the memory lane for several days rather than the single day it was generated on: 3 days for a short trip, up to 7 for a longer one.

### Trip photo curation

Trip memories show a few representative photos instead of every near-duplicate burst:

- Photos taken within 2 minutes of the previous selected photo are collapsed.
- Small trips keep up to 6 representative photos.
- Medium trips use 7 or 8 photos depending on day and photo count.
- Long trips use up to 10 photos and preserve coverage across the trip window.

## Nightly generation

The **Generate memories** nightly task creates both **On this day** memories and rule memories, **for every album that holds at least one photo**. It works a few days ahead, so a memory is already in place on the day it is due.

- **On this day** is one pass per album: for each day in the window, the album's photos from that calendar day in earlier years become memories. The admin toggle is the only switch; see [Memory types you can turn on or off](#memory-types-you-can-turn-on-or-off).
- **Rule memories** run per album for the current day and are capped at **6 rule-generated cards per album per day**. If one rule fails for an album, Gallery logs the failure and carries on with the remaining albums and rules.

Each memory is stamped with its album (`albumId`) and with the album's first owner. Deleting an album deletes its memories.

You can enable, disable, or reschedule this task from **Administration → Settings → Nightly Tasks**. The same setting is exposed as `nightlyTasks.generateMemories` in the [config file](/install/config-file).

## The Memories page

You can browse retained memories from **Memories** in the Library section of the web sidebar. The page shows **one section per album**, in the same order as the **Albums** page, and each album title links to that album. Albums that have no memories are skipped.

Inside a section the album's memories appear as cards. The filter button on the page decides whether memories that are not due yet are included; when they are, they come first under an upcoming heading. Opening a card uses the full-screen memory viewer, which steps through the neighbouring memories. The viewer offers no save, delete, edit or remove-photo control: a memory is a view of the album's photos — open the album to work with them.

## Memory types you can turn on or off

Every memory type is controlled at two independent layers:

- **Admin availability** is a global per-type switch, set by the admin. A type that is disabled here is never generated for anyone and disappears from every user's settings.
- The **per-user toggle** lets each user decide whether they personally see a rule type the admin leaves available. **On this day** is an album memory and has no personal switch: only the admin toggle applies to it.

A user sees a memory only when the type is available globally and, for a rule type, enabled in that user's own settings.

The built-in types each have a stable key used in configuration:

| Type key            | Setting label           | Controls                                                                      |
| ------------------- | ----------------------- | ----------------------------------------------------------------------------- |
| `on_this_day`       | On this day             | "N years ago" photo memories                                                  |
| `recent_trip`       | Recent trips            | Recent trip rule memories                                                     |
| `month_recap`       | This month              | A past year's photos from this calendar month, shown early in the month       |
| `on_this_day_place` | On this day, in a place | This date across two or more past years, when those days cluster in one place |
| `season_recap`      | Season recap            | A past meteorological season, shown when the new season begins                |
| `people_together`   | People together         | Two people or pets often photographed together in a past year                 |
| `video_moments`     | Video moments           | Videos you filmed in this month of a past year                                |
| `trip_anniversary`  | Trip anniversaries      | A past trip resurfaced on the anniversary of the day it began                 |
| `themed`            | Themes                  | Photo themes like sunsets, food, and beach days, found automatically          |
| `person_throwback`  | Times with someone      | A warm chapter with someone who has not appeared in your photos for a while   |

All default to **on**.

`themed` (Themes) also needs [Smart Search](/features/searching) enabled: it matches photos to a rotating monthly theme (sunsets, food, beach days, etc.) via CLIP embeddings. If smart search is off or the machine learning service is unavailable, Gallery skips the rule for that night. It does not raise an error.

Two of these types are tunable in **Administration → Settings → Memories**, or via the [config file](/install/config-file):

- **Theme match threshold** (`memories.themeMaxDistance`, default `0.75`): how close a photo must be to the month's theme. This is a text-to-image CLIP distance, so it is much larger than a face-matching threshold; values under `0.5` usually yield no themed memories at all.
- **Person throwback dormancy** (`memories.personThrowbackDormancyMonths`, default `6`): how long someone must be absent from your photos before `person_throwback` can resurface them.

### When each type appears

Most generated types are anchored to a day of the month, and a type only generates on its own day, so a new server does not produce all of them right away. Dates are evaluated in UTC.

Once created, a memory stays in the memory lane on the home page for its visibility window. After the window closes the memory is kept and stays browsable under **Memories** in the Library sidebar; it just stops appearing on the home page.

| Type key            | Generated on                                       | Stays in the memory lane for |
| ------------------- | -------------------------------------------------- | ---------------------------- |
| `on_this_day`       | every day                                          | 1 day                        |
| `recent_trip`       | every day                                          | 3–7 days, matching the trip  |
| `on_this_day_place` | every day                                          | 1 day                        |
| `trip_anniversary`  | every day (the anniversary of a past trip's start) | 3–7 days, matching the trip  |
| `month_recap`       | the 1st                                            | 7 days                       |
| `video_moments`     | the 8th                                            | 5 days                       |
| `person_throwback`  | the 13th                                           | 7 days                       |
| `people_together`   | the 20th                                           | 7 days                       |
| `themed`            | the 22nd                                           | 5 days                       |
| `season_recap`      | the 1st of March, June, September, and December    | 10 days                      |

A type generates a memory only when the album has enough matching photos for it, so a qualifying day does not guarantee a card. The cap of 6 rule memories per album per day also applies, and it counts memories still inside their window from earlier days: when more qualify than there is room for, the highest-scoring cards win and the rest are skipped. **On this day** memories are not part of that cap.

`on_this_day_place` is deliberately narrow, because it sits on top of what `on_this_day` already shows. A year counts towards it only if that year has at least 4 photos on this date and at least 60% of that year's geotagged photos for the day are in one place, and the memory is only created when **two or more** years qualify for the same place. One year in one city is what the plain **On this day** card already shows, so naming the city would add nothing. Two years in one place is something no other memory type tells you. The result is a single card covering all the qualifying years ("11 photos from 2021 and 2023"), with its photos drawn evenly from each year rather than from whichever year you shot most.

Because it then describes the same days as the plain **On this day** cards, it replaces them: for each year it covers at least 75% of that year's photos for the day, that year's plain card is removed instead of sitting next to it holding the same photos. Below 75% that year's plain card is kept, because the place card only holds photos from the one dominant city and dropping it would hide the rest of that day. This is decided per year, so one card can replace one of its years and leave another. Only newly generated memories are affected: any duplicate pair already in your library stays until it ages out under `memories.retentionDays`.

### Per-user rule toggles

Each user manages their own rule memory types from **Account Settings → Features → Memories**. Below the master memory switch, a toggle appears for every **rule** type the admin has made available. Turning one off immediately hides that user's existing memories of that type from the memory lane and the Memories page. It does not stop the album from generating them — the other members of the album still see them. **On this day** has no personal toggle.

### Admin settings

You configure global memory availability and retention from **Administration → Settings → Memories**. If you run Gallery with a [config file](/install/config-file), the settings page is read-only and these values must be changed in the config file instead. Per-user toggles are stored per user and stay user-controlled even when a config file is in use: the config file only sets which types are globally available.

| Setting                  | Default | Behavior                                                                                                               |
| ------------------------ | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| `memories.retentionDays` | `365`   | Number of days to keep generated memory records. Set to `0` to keep memory records forever.                            |
| `memories.types`         | `{}`    | Per-type global availability map (`{ "<type key>": true \| false }`). Omitted keys default to on (see the keys above). |

Disabling a type globally (for example `"recent_trip": false`) stops generation of that type, removes it from every user's settings, and immediately hides existing memories of that type.

Memory retention removes generated memory records older than `memories.retentionDays`. It uses the memory display date (`showAt`) when available, otherwise the memory creation date. Nothing is exempt: memories are read-only, so nothing can be saved past retention. Cleanup still removes links to hidden, archived, or deleted assets even when `memories.retentionDays` is `0`.

The per-type switches only control which memory types are generated and shown. The global `nightlyTasks.generateMemories` setting controls whether the nightly task runs at all. Turn it off and no generated memory type is produced, whatever the per-type and per-user settings say.

#### Legacy `birthday` / `recentTrips` fields

Earlier versions exposed two booleans, `memories.birthday` and `memories.recentTrips`. `memories.recentTrips` is **deprecated but still honored** for back-compat as an alias of `memories.types["recent_trip"]`. `memories.birthday` is accepted but ignored: birthday memories are no longer generated.

Resolution precedence per type is: an explicit `types[key]` wins, otherwise the legacy boolean is used, otherwise the type defaults to on. Prefer the `types` map for new configuration, since it also covers `on_this_day`, which the legacy fields could not control.

Example config-file override that keeps trips, turns off **On this day**, and keeps memory records forever:

```json
{
  "memories": {
    "retentionDays": 0,
    "types": {
      "on_this_day": false,
      "recent_trip": true
    }
  }
}
```

## API behavior

Every memory carries `albumId`, the album it belongs to. Who can read a memory is decided by album membership (`album_user`): every member of the album can list and open its memories, and a soft-deleted album hides its memories.

- **On this day** memories use `type: "on_this_day"` with `data.year`.
- **Rule memories** use `type: "rule"` with a `data` object holding the `ruleId`, the facts the rule recorded in `data.context` (place, counts, years, …) and a score. The web app assembles the title and subtitle from those facts in the viewer's language; a memory created by an older version may still carry `title`/`subtitle`, and those are shown as they are.

Memories are read-only: `POST /memories`, `PUT`/`PATCH`/`DELETE /memories/:id` and the asset add/remove endpoints answer **403 `Memory is read-only`**. `isSaved` and `seenAt` remain in the response shape for client compatibility and are never set.
