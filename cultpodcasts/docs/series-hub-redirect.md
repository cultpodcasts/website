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
- **A TV show that became a NewsShow** (Panorama, RPP #1616): KV `tv/{old}` = `news/{new}` (the value carries the hub). `/tv/{old}` goes to `/news/{new}`, and `/tv/{old}/{id}` to `/news/{new}/{id}` (query kept). A TV episode short id (`t` prefix) is rewritten as the same playable's news report short id (`n` prefix) so it is one 301, not two (the report page would otherwise 301 the prefix itself). Values that are not `news/{name}` never redirect item paths. Example: `tv/bbc-panorama` = `news/panorama`; the slice 6 migration (RPP #1646) writes the key, this repo only reads it.

`_routes.json` sends `/news/*` and `/tv/*` to the Worker. Before this they fell through to the prerendered homepage (wrong meta, homepage `ng-state`).

## News show hubs (RPP #1616 slice 5)

`/news/{slug}` is one route for two hubs. `NewsHubComponent` keeps the server-rendered SEO on the shell (`connectCatalogueHubSeo("news")` asks Api `/pagedetails/news/{slug}`; the Api resolves organisation vs show from the name, so the call is the same for both). The deferred `NewsHubListComponent` then asks `NewsHubService.resolve(slug)`:

| Slug is | Probe | List filter |
|---|---|---|
| A NewsShow | a show report whose `newsShowName` is the slug (case and `-`/`_`/space ignored, so `/news/panorama` finds `Panorama`), found by full-text search of `newsShowName` (Azure holds it searchable-only), else by exact `newsShowName eq '{slug}'` (D1 holds it filterable; latched off once refused). Exactly one matching show, else the organisation | `contentKind eq 'NewsReport' and newsShowId eq '{id}'` (only that show's reports; `seriesName` is the organisation) |
| An organisation | no such report (or no show fields, or a search error) | `contentKind eq 'NewsReport' and seriesName eq '{org}'` (shows and desk reports), as before |

Organisation and show keys are globally unique (`newsshow-` file keys share the organisation namespace), so a slug is never both. The list loads once, after the probe, with the right filter, and the show hub is headed with the show's own name. Names whose RPP slug differs by punctuation are not matched; the durable fix is a filterable `newsShowSlug` (RPP #1651).

- **Org hub** shows a **Shows** strip (`NewsOrganisationShowsComponent`) linking to each show's hub. It is read from the newest 100 of the organisation's reports that sit under a show (`newsShowId ne null`, filterable on both engines), so an organisation with more show reports than that can omit a show whose reports are all older; a curator list endpoint would remove that limit.
- **Show hub** shows **Part of {organisation}** (from the reports' `seriesName`) and the sort menu only. Index / Edit / Submit / Rename call the news-organisation endpoints, so they are hidden (`parentCuration = false`); an Edit NewsShow UI is a follow-up.
- **Report pages:** a report under a show lives at `/news/{show}/{n-id}` (`newsReportSlug`: show name, else the organisation). Cards, shares and the moved-kind 301 (`movedKindRedirect`) use that slug, so `/news/{org}/{id}` for a show report 301s once to the show path. The id is resolved by the existing report path (name lookup, then id fallback). Desk reports keep `/news/{org}/{id}`.
- The show fields are read from search, not from the `newsshow-{slug}.json` public file: the website has no public-file read path, only `/search` and `/pagedetails`.
## Server render and meta

`/news/*` and `/tv/*` are server-rendered like `/podcast/*`:

```mermaid
flowchart TD
  R["/news/{name} or /tv/{name}"] --> K{"KV news/{name} or tv/{name}?"}
  K -->|yes| M[301 to the new name]
  K -->|no| S["SSR: connectCatalogueHubSeo"]
  S --> P["GET Api /pagedetails/{news|tv}/{name}"]
  P -->|200| T["title, description, og/twitter image"]
  P -->|400 / error| F["title = name"]
  I["/news/{name}/{id} or /tv/{name}/{id}"] --> E["SSR: kind-episode-page, /pagedetails/{name}/{id}"]
```

- Hubs: `connectCatalogueHubSeo` (`src/app/catalogue-hub-seo.ts`) calls Api #175's `/pagedetails/{news|tv}/{name}` on the server. The list itself stays in the client `@defer`, so the server renders the loading placeholder.
- Report / episode pages already had the server page-details branch in `kind-episode-page.ts`; it now runs.
- `/film/*` is not routed to the Worker yet.
