# Series hubs and moved-kind redirects

`/tv/{name}` and `/news/{name}` browse a transferred series the same way `/podcast/{name}` browses episodes: Search `count` in the heading, subject pills, and infinite scroll via `InfiniteScrollStrategy` (`getTake(1)` is 20, then 100) plus `ScrollDispatcher`.

Old `/podcast/{name}` links 301 to a hub only when Search still has **transferred parent kinds** (`NewsReport` or `TvShowEpisode`). Film is not a parent. Remaining `Episode` rows are not a reason to leave the podcast page.

```mermaid
flowchart TD
  A["/podcast/{name} with no episode id"] --> B["Search: seriesName + NewsReport or TvShowEpisode"]
  B -->|unknown seriesName| C["Retry podcastName + same kinds"]
  B -->|hit| D["301 to /news or /tv from newest transferred hit"]
  C -->|hit| D
  B -->|empty or other error| E["Stay on /podcast/"]
  C -->|empty or other error| E
```

## Hub menu

The hub toolbar has the same menu as the podcast page (`SeriesHubMenuComponent`). The trigger shows the sort order.

| Item | Who | Calls | Flag (`environment.catalogueParentCuration`) |
|------|-----|-------|------|
| Edit News Outlet / Edit TV Show | Curator | `GET` then `PATCH /newsorganisation/{id}` or `/tvshow/{id}` (curate). Only changed fields are sent; rename is not in this form. Saving `Removed` asks for confirmation first | `edit` |
| Submit Url for News Outlet / TV Show | Curator | `GET /{root}/{name}` for the id, then `POST /submit { url, parentKind, parentId, parentName }`. See [Submit URL flows](submit-url-flows.md#submit-to-this-news-outlet-or-tv-show) | `submit` |
| Rename News Outlet / TV Show | Admin | `POST /newsorganisation/name/{name}` or `/tvshow/name/{name}` with `{ newName }` (admin scope) | `rename` |
| Newest first / Oldest first | Everyone | Search `orderby` `release desc` / `release asc` | always |

The edit dialog uses the podcast edit dialog's tabbed layout and styles (`mat-tab-group`, full-width fields):

| Tab | Fields |
|-----|--------|
| Details | Spotify Id, Apple Id (blank sends `nullAppleId: true`), YouTube channel id, YouTube playlist id (+ read-only previous playlist ids) |
| Flags | Removed (confirm dialog: every report / episode is hidden) |
| Subjects | Default subject and ignored subjects (the podcast dialog's `/subjects` selects with typing filter), ignored associated subjects, known terms |
| Social | Twitter, Bluesky, hashtags, enrichment hashtags |
| Meta | Publisher, description, language (the podcast dialog's `/languages` select; "No Language" sends blank), search terms |
| Identity (TV only) | IMDb and TheTVDB URLs |

## News report and TV episode edit

The news report and TV episode pages render `PodcastEpisodeComponent` with `emitCuratorEdit`, so the curator
**Edit Episode** item opens `EditNewsReportDialogComponent` / `EditTvShowEpisodeDialogComponent` instead of the
podcast Edit Episode dialog (which calls the podcast-only `GET /episode/{podcast}/{id}`). The same dialogs open from
the submit snackbar's **Edit**.

| Call | Purpose |
|------|---------|
| `GET /newsreport/{id}` or `/tvshowepisode/{id}` (curate) | Playable fields, parent id/name, and IMDb / TheTVDB for TV |
| `GET /subjects`, `/people`, `/languages` | Same lookups as the podcast Edit Episode dialog |
| `GET /newsorganisation/{parentId}` or `/tvshow/{parentId}` | Parent default subject, hoisted in the subject select (best-effort) |
| `PATCH /newsreport/{id}` or `/tvshowepisode/{id}` (curate) | Only the changed fields (`PlayableFieldsChangeRequest`); 202 |

Both dialogs share `PlayableEditFieldsComponent` (the tab group) and `PlayableEditDialogBase` (load / save), laid out
like the podcast Edit Episode dialog:

| Tab | Fields |
|-----|--------|
| Details | Parent (read-only), title (required), description |
| Flags | Posted (behind the `redditPost` switch), Tweeted, Bluesky remove (`unBluesky`), Ignored, Removed, Explicit |
| Meta | Release (date), duration (`h:mm:ss`), subjects, search terms, hash tag, language (English = unset, sends `""`) |
| Guests | Guest select, Add person / Edit person |
| Identity (TV only) | IMDb and TheTVDB URLs (omit = unchanged, `""` clears). Replaces the old identity-only dialog |
| Urls | `services` page URLs via `app-film-links-edit` (same wire / PATCH shape as film; episode dialog naming) |
| Images | Per-service image URLs via `app-film-images-edit` (preview + clear; PATCH `services.*.image`) |

Urls + Images match the podcast episode editor. The playable PATCH sends only changed `url` / `image` members per key; removing a URL clears both (`{ url: '', image: '' }`). Parents are not renamed here.

On these pages the curator menu has no **Post Episode** (it is podcast-only), and the search bar is not scoped to the
outlet / show: a search goes to `/search/{term}`.

The `/episodes/{ids}` review page reads the optional `contentKind`, `parentId`, `parentName`, `slug` and `path` from
`GET /episode/{id}` (RPP #1063 / Api #179). Rows link to `path` when it is set; otherwise they build `/news`, `/tv` or
`/film` with the short id from `contentKind`, and fall back to the `/podcast` link when there is no `contentKind`.
Saves from that page go to the kind's route: `PATCH /newsreport/{id}`, `/tvshowepisode/{id}` or `/film/{id}`
(`PATCH /episode/{podcastId}/{id}` is podcast-only). The row menu opens the news / TV edit dialog. Post Episode,
tweet / Bluesky post, Edit / Index Podcast and Delete are only shown or allowed on podcast rows, because
`/episode/publish` is podcast-only.

Film edit is not wired yet.

There is no Index item: there is no indexer endpoint for a news outlet or TV show yet.

Flags are on in every environment (dev, local, staging and production) now that each item's backend is live. Set one to `false` to hide that item. The empty hub ("There were no results") shows a **Curate** trigger with only the curation items, so a curator can still submit to an outlet with no reports yet.

## Renamed hub redirect

An admin rename makes RPP write KV `news/{old}` or `tv/{old}` → `{new}` in the Pages `redirects` namespace. The Pages Worker (`server.ts` → `renamedSeriesRedirect` in `src/app/kv-redirect.ts`) 301s:

- `/news/{old}` and `/tv/{old}` (optional trailing slash, query kept) to `/news/{new}` / `/tv/{new}`.
- A rename redirects exact hub paths only. `/news/{old}/{id}`, `/tv/{old}/{id}` and `/film/…` are not redirected by a rename (a TV show that moved to news is the exception below).
- Podcast redirects are unchanged: KV key `{old}`, the rest of the path kept.
- **A TV show that became a NewsShow** (Panorama, RPP #1616 / #1652): KV `tv/{old}` = `news/{org}/{show}` (the value carries the nested hub; segments are names, not slugs). `/tv/{old}` goes to `/news/{org}/{show}`, and `/tv/{old}/{id}` to `/news/{org}/{show}/{id}` (query kept). A TV episode short id (`t` prefix) is rewritten as the same playable's news report short id (`n` prefix) so the prefix needs no second 301 (the report page would otherwise 301 the prefix itself). The item redirect is a single hop only when `{org}` and `{show}` are the display names the report page canonicalises to (`newsReportItemCommands`, `movedKindRedirect`, compared case-sensitively): `news/BBC News/Panorama` lands directly on `/news/BBC%20News/Panorama/{n-id}`, while other casing is followed by a second 301. Values that are not `news/{org}/{show}` (or the legacy flat value below) never redirect item paths. Example: `tv/bbc-panorama` = `news/BBC News/Panorama`; the slice 6 migration (RPP #1646) wrote the flat key and RPP #1652 rewrites it to the nested value, this repo only reads it.
- **Transition window (flat value):** before RPP rewrites the key, the value is still the flat `news/{show}` written by slice 6. `kv-redirect.ts` still reads it and redirects to the flat `/news/{show}[/{id}]`, because the organisation is not in that value. Since the flat show route is dropped, that target is a dead end (the segment is looked up as an organisation): `/tv/{old}` lands on an empty hub; `/tv/{old}/{id}` lands on the report page, whose id lookup then 301s to the nested path. The window closes when RPP flips the KV value, which runs immediately after the nested-routes website deploy (Jon, 2026-12-03: accepted, no flat-to-nested lookup mapping in the edge redirect). Remove the flat reading afterwards.

`_routes.json` sends `/news/*` and `/tv/*` to the Worker. Before this they fell through to the prerendered homepage (wrong meta, homepage `ng-state`).

## News routes (RPP #1652: nested outlet / show)

The slice 5 flat `/news/{show}` is replaced by routes nested under the outlet (Jon, 2026-12-03, amending #1616). The outlet segment is the organisation's display name, matched exactly and case-sensitively, as org hubs always were (Jon, 2026-12-03: parity accepted, not a regression; /news/bbc%20news is an empty hub today, so /news/bbc%20news/panorama behaves the same and there is no outlet canonicalisation resolver). The show segment is a show name or its RPP slug, case- and separator-insensitive.

| URL | Page |
|---|---|
| `/news/{outlet}` | Organisation hub: its shows (strip) and desk reports |
| `/news/{outlet}/{show}` | Show hub: only that show's reports |
| `/news/{outlet}/{show}/{id}` | Report under a show |
| `/news/{outlet}/{id}` | Desk report (a report with no show), unchanged |
| `/news/{show}` and `/news/{show}/{show-report-id}` | **Dropped.** No alias: `{show}` is looked up as an organisation, so it is an empty organisation hub unless an organisation has that name |

**The 2-segment rule** (`src/app/news-routes.ts`). `/news/{outlet}/{x}` is a desk report or a show hub. The second segment decides: if `isNewsItemId(x)` (it parses as a full GUID, an unprefixed short id or a kind-prefixed short id, exactly the ids the report page accepts) it is a **desk report**; any other segment is a **show hub**. Two URL matchers in `app.routes.ts` (`newsDeskItemMatcher`, `newsShowHubMatcher`) apply the rule before the plain `news/:slug/:show/:query` and `news/:slug` routes; params are always `slug` = outlet, `show`, `query`. The Api's `/pagedetails/news/{outlet}/{second}` applies the same rule. A show named like a 22/23-character base64url string with no spaces would read as an id; real names contain spaces or are shorter.

`NewsHubComponent` keeps the server-rendered SEO on the shell (`connectCatalogueHubSeo("news")` asks Api `/pagedetails/news/{outlet}` for the organisation, `/pagedetails/news/{outlet}/{show}` for a show; an unknown show is a 400 and the title falls back to the show name). The deferred `NewsHubListComponent` then asks `NewsHubService.resolve(outlet, show)`:

| URL is | Lookup | List filter |
|---|---|---|
| `/news/{outlet}` | none (anything that is not nested is an organisation, exactly as before shows existed) | `contentKind eq 'NewsReport' and seriesName eq '{outlet}'` (shows and desk reports) |
| `/news/{outlet}/{show}`, the organisation has that show | the Api's `resolveNewsShow` rules (Api#339) **inside the organisation**: full-text search of `newsShowName` (`searchFields`, relevance order, top 100; Azure holds it searchable-only) over the organisation's show reports (`seriesName eq '{outlet}' and newsShowId ne null`), using sanitised words of the segment; a show whose name equals the segment (trimmed, case-insensitive) wins, else the one show whose RPP slug (`FileKeyFactory` port: `todays_brief` finds `Today's Brief`) is a form of the segment. When D1 served the probe, or it failed, an exact `newsShowName eq '{show}'` filter (same organisation) is the second chance (never sent after an Azure answer; latched off only by a 400). Exactly one match | `contentKind eq 'NewsReport' and newsShowId eq '{id}'` |
| `/news/{outlet}/{show}`, no such show in the organisation (unknown, another organisation's show, two shows tie) | none matched | **no list**: an empty "has no show named" hub with a link to the organisation. Never the organisation's own list (`unknown-show`) |
| the lookup itself failed | search error with no match | "Failed to load this news hub" (`unavailable`) |

RPP claims `news-` (organisation) and `newsshow-` (show) file keys separately in `FileKeyClaims`; because a show is only ever looked up inside its organisation, the cross-kind name collision of the flat route is gone. A filterable `newsShowSlug` on the search document (RPP #1651) retires the slug port here and in the Api. The slug port cannot know a `_2` collision suffix or a key kept after a rename. The list loads once, after the lookup, with the right filter. The show hub is headed with the show's own name, and the tab title is set to it (the shell had set the raw segment).

- **Org hub** shows a **Shows** strip (`NewsOrganisationShowsComponent`) linking to `/news/{org}/{show}` (`newsShowHubCommands`). It is read from the newest 100 of the organisation's reports that sit under a show (`newsShowId ne null`, filterable on both engines), so an organisation with more show reports than that can omit a show whose reports are all older; a curator list endpoint would remove that limit.
- **Show hub** shows **Part of {organisation}** (the route's outlet) linking to the organisation hub `/news/{org}`, and the sort menu only. Index / Edit / Submit / Rename call the news-organisation endpoints, so they are hidden (`parentCuration = false`); an Edit NewsShow UI is a follow-up.
- **Report pages:** a report under a show lives at `/news/{org}/{show}/{n-id}` (`newsReportPageCommands(org, id, show)` / `newsReportItemCommands(hit)`). Cards, shares and the moved-kind 301 (`movedKindRedirect`, `GuidService.movedPlayablePath`) use it, so `/news/{org}/{id}` for a show report, or a report under the wrong show, 301s once to the nested path. SSR meta asks `GET /pagedetails/news/{org}/{show}/{id}` for a show report (the Api refuses a report not under that show and the page canonicalises), `/pagedetails/{org}/{id}` for a desk report. The report page's back link goes to the show hub (`/news/{org}/{show}`) for a show report. The id is resolved by the existing report path (organisation-scoped lookup, then id fallback). Old flat `/news/{show}/{id}` links are not aliased on purpose, but the report page's existing id fallback (it always tolerated a wrong parent name, e.g. after an organisation rename) still canonicalises them to the nested path; that is incidental, not a promised route.
- The show fields are read from search, not from the `newsshow-{slug}.json` public file: the website has no public-file read path, only `/search` and `/pagedetails`.
## Server render and meta

`/news/*` and `/tv/*` are server-rendered like `/podcast/*`:

```mermaid
flowchart TD
  R["/news/{outlet}, /news/{outlet}/{show} or /tv/{name}"] --> K{"KV news/{name} or tv/{name}?"}
  K -->|yes| M[301 to the new name]
  K -->|no| S["SSR: connectCatalogueHubSeo"]
  S --> P["GET Api /pagedetails/{news|tv}/{name} or /pagedetails/news/{outlet}/{show}"]
  P -->|200| T["title, description, og/twitter image"]
  P -->|400 / error| F["title = name"]
  I["/news/{outlet}/{id}, /news/{outlet}/{show}/{id} or /tv/{name}/{id}"] --> E["SSR: kind-episode-page, /pagedetails/{name}/{id} or /pagedetails/news/{outlet}/{show}/{id}"]
```

- Hubs: `connectCatalogueHubSeo` (`src/app/catalogue-hub-seo.ts`) calls Api #175's `/pagedetails/{news|tv}/{name}` on the server. The list itself stays in the client `@defer`, so the server renders the loading placeholder.
- Report / episode pages already had the server page-details branch in `kind-episode-page.ts`; it now runs.
- `/film/*` is not routed to the Worker yet.

## TV shows owned by a news organisation (RPP #1414)

A TV show may belong to a news organisation (Panorama / BBC News). Jon, 2026-12-12: hub `/news/{org}/{name}`, playables `/news/{org}/{name}/{shortId}`, no literal kind segment; the hub lists what belongs to the organisation with the D1 facet filter `newsOrganisationId eq '<guid>'`. **Everything here is behind `environment.tvShowNewsOrganisation` (false in every environment).** Off: no extra request anywhere and every TV URL stays `/tv/...`.

| URL | Page |
|---|---|
| `/news/{org}/{name}` | The org's NewsShow `{name}` if it has one (a NewsShow wins a name clash); otherwise the TV show `{name}` when the org owns it |
| `/news/{org}/{name}/{t short id}` | A TV episode (`TvShowEpisodeComponent`; `newsTvShowEpisodeMatcher`, 4 segments, last is a `t`-prefixed short id). `{n id}` is a report under a NewsShow, as before |
| `/tv/{name}` of an owned show | 301 once to `/news/{org}/{name}` (`redirectOwnedTvShowHub`, query and fragment kept) |
| `/tv/{name}/{id}`, `/podcast/{name}/{id}` of an owned TV episode | 301 once to `/news/{org}/{name}/{t id}` (`movedKindRedirect`) |

The owner is read from search hits, not from a curator endpoint: a TV-episode hit carries `newsOrganisationId` and `newsOrganisationName` (SearchResult). The hub accepts a TV show only when the newest episode hit's `newsOrganisationName` equals the `{org}` segment (exact and case-sensitive, like every news hub). The list is `contentKind eq 'TvShowEpisode' and seriesName eq '{name}' and newsOrganisationId eq '{guid}'` (`ownedTvShowHubFilter`). Cards, share links, the parent link and the canonical redirect all go through `owningNewsOrganisation(hit)` in `catalogue-links.ts`.

**Needs, in order, before the flag is turned on:** Api#366 deployed (filter) and migration 0005 applied, an Api follow-up that returns `newsOrganisationId` and `newsOrganisationName` on TV-episode hits (not in Api#366), RPP `d1Search:SendNewsOrganisationId` on, a full D1 rebuild.

**More enable preconditions (review cycle 1):**
- **Name clash.** An organisation must not have a NewsShow and an owned TV show with the same name: the hub resolves the NewsShow first, but the `/tv` guard, `movedKindRedirect`, cards and the parent link canonicalise the TV show to the same `/news/{org}/{name}`, so its own episodes would be unreachable. The Api/curator must refuse such a name (Jon's open question 2 on #1414); the website does not check it, since the redirects are synchronous and a check would cost extra searches per request.
- **SSR page details.** The nested hub's server SEO asks `/pagedetails/news/{org}/{show}`, which resolves NewsShows only, so an owned TV hub would lose its description and og image. Needs an Api page-details fallback for an owned TV show (ticket cultpodcasts/RedditPodcastPoster#1760).
- **Cost.** With the flag on, the `/tv/{name}` guard adds one search per view, and the nested hub makes the NewsShow probe, the exact lookup and then the TV lookup.
- Other `/tv/{name}` builders (search suggestions, the hub menu's navigation) still link to `/tv/...` and reach the nested path through the guard's 301. Cards, share links, the parent link and the episode page back-link use the nested path directly.
- The route `/news/{org}/{name}/{t id}` is matched only while the flag is on; off, it is the report route as before.

**Not done yet:** the organisation page's strip of its TV shows (it needs the organisation's guid from its name, which no public endpoint gives), edge KV redirects for a show that gains an owner, and the review page's parent links.
