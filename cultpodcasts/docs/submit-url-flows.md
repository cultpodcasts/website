# Submit URL flows

How the client turns an episode URL into `POST /submit`, which Worker/Azure endpoints it calls, and what each response does next.

**Auth model:** [`auth0-roles-and-permissions.md`](./auth0-roles-and-permissions.md) — roles vs permissions, `Submitter`/`submit` vs `Curator`/`curate`.

**API business rules are canonical.** Worker Vitest in sibling repo `Api` (`tests/submit-lookup.business-rules.spec.ts`) executes handlers against the case table. UI tests do not invent a parallel API.

**Fixture (copy from Api):** `Api/tests/fixtures/submit-url-contract.ts` → `src/app/submit-url-contract.ts` (keep byte-identical). Cases 1–7, actors, HTTP sequence (method/path/body/status/D1 vs Azure), and persist bodies. Check copies with `pwsh ../scripts/assert-submit-url-contract-copy.ps1` from `cultpodcasts/` when the Api repo is a sibling.

**Streaming orchestration contract (copy from Api):** `Api/tests/fixtures/streaming-submit-contract.ts` → `src/app/streaming-submit-contract.ts`. Membership `service` enum, prepare/submit fetch policy, fake lookup-by-URL for every streaming ServiceKey. Docs: [`streaming-submit-orchestration.md`](./streaming-submit-orchestration.md). Assert: `pwsh ../scripts/assert-streaming-submit-contract-copy.ps1`.

**UI business rules (Vitest):** `src/app/submit-url-flows.business-rules.spec.ts` consumes that fixture and asserts client helpers (`shouldCallSubmitUrlLookup`, `generalDropSeriesForActor`, persist body helpers) emit the **same** requests the fixture says that actor sends. Also `src/app/submit-ingest-ux.ts`, `src/app/submit-series.util.ts`, `src/app/submit-series-conflict.ts`. Streaming shape permutations: `src/app/streaming-submit-contract.business-rules.spec.ts`.

**Faked-API e2e + video:** `e2e/submit-url-flows.spec.ts` (no Auth0 / Azure). Fake API (`e2e/submit-url-flows/fake-api.ts`) is a thin adapter over the same contract: lookup 401 when signed out; Submitter/Curator lookup 200; unsigned POST is D1 `{ success: "Submitted" }`; Submitter/Curator POST is Isolated `SubmitUrlResponse` + `X-Origin`. From `cultpodcasts/`:

```bash
npx playwright install chromium
npm run test:e2e:submit-url
```

Videos: `test-results/**/video.webm` (gitignored). The **video tour** (`e2e/submit-url-flows.tour.spec.ts`) is paced: each case opens with a plain-language intro that states **signed out / not Curator vs Curator**, then the homepage / Add Podcast / drop-target / confirm UI, with a live **HTTP overlay** (GET probes and gold **POST /submit** persist bodies). Homepage general drop is shown first as **signed out** (**POST /submit only** — D1; no lookup). Each tour case has a matching Vitest in `src/app/submit-url-flows.business-rules.spec.ts`.

**Siblings:** RedditPodcastPoster PR submit (`GET`/`POST` Isolated `SubmitUrl` + prepare/extract); Api Worker `GET /submit/lookup`, `POST /submit/prepare`, `POST /submit`, `GET /podcast/{name|id}`.

## Purpose

Four ingest surfaces share one command (`POST /submit`) and optional probes. Series attach is the **exception**. The podcast-page overlay stays **two** drop targets; the other-series check is a dialog after drop, not a third zone.

## Endpoints

Client talks to the **Cloudflare Worker** (`environment.api`). The Worker proxies Azure Functions (`api-infra`). Isolated Functions have no Swagger; Worker OpenAPI is the public contract.

| Worker | Azure | Auth | Role |
|--------|--------|------|------|
| `GET /submit/lookup?url=` | `GET /api/SubmitUrl?url=` | Worker: `submit` or `curate`. Isolated accepts **`submit` OR `curate`**. | Read-only membership. **Submitter** or **Curator** only — never signed-out. No HTML scrape. |
| `POST /submit/prepare` | `POST …/SubmitUrl/prepare` or `/extract` | `submit` or `curate` | Streaming HTML fetch + extract; caches meta for submit. Unknown streaming after lookup. |
| `POST /submit` | D1 queue, or `POST /api/SubmitUrl` if `submit`/`curate` JWT | none → D1; `submit` or `curate` → Azure | Command. Signed-out → **D1 only**. Worker may inject trusted `prefetchedMeta`. |
| `GET /podcast/{name}` | GET podcast by name | `curate` | Unique → id; missing → 404; many → **409** UUID list. |
| `GET /podcast/{id}` | GET podcast by id | `curate` | Catalogue row for conflict pickers. |

Worker **forwards** Azure 400 / 404 / 409 on POST (and lookup 400 / 404). Those are not D1-queued as success.

`POST /submit` 200 bodies:

- Signed-out (D1): `{ "success": "Submitted" }` — no `X-Origin`.
- Submitter/Curator (Azure Isolated): `{ "success": { "episode", "podcast", "episodeId", "podcastId", … } }` plus `X-Origin: true`.

`POST /submit` body always includes an absolute `http`/`https` `url`. Optional `podcastId` / `podcastName` only when the flow is attach or name-create.

Lookup **200** shapes:

- Known unique: `{ known: true, podcastId?, podcastName?, kind?, service?, contentKind?, parentName? }` — `podcastId` / `podcastName` optional (often absent for Film / TV / News); `contentKind` is `Episode` \| `Film` \| `TvShowEpisode` \| `NewsReport`; `parentName` is the TV show / news outlet (omitted for Film); `service` when streaming
- Unknown: `{ known: false, kind: "podcast-service" \| "streaming" \| "unrecognised", service?, podcastName? }` — streaming includes `service` (ServiceKeys)
- Ambiguous: `{ known: false, ambiguous: true, kind, service?, podcastIds }` (**200**, not 409)

See also [`streaming-submit-orchestration.md`](./streaming-submit-orchestration.md).

Name **409** is a **shared podcast name**, not URL membership. Do not confuse the two.

POST `submit-url` also refuses a new organisation, TV show or film whose name is a live redirect source (RPP #1800). RPP answers **409** `{ message, retryable: false, redirectKey, redirectTarget }` (an object body, never the UUID-array picker) and **503** `{ message, retryable: true }` when the redirect store cannot be read. The browser calls the Cloudflare Api Worker, whose submit proxy (`Api` `src/submit.ts`) forwards `[400, 404, 409, 422]` and a retryable-JSON 503 (`{ message, retryable: true }`, Api#380 / #381); `src/proxyToAzure.ts` rewrites any other non-success upstream status to a Worker 500 `{ error: "Error" }` (and `submit.ts` retries once on an upstream 502/503 first). So:

- **409 works end to end:** the dialog shows `message` as plain text (`submitUrlErrorDisplay` in `submit-url-rejection.ts`).
- **503 works end to end:** the Worker forwards the retryable 503 and the dialog shows the `message` plus "You can try again." (unless the message already says retry). A 503 without that body stays a generic error.

## Map

Every valid URL is matched locally, then (optionally) probed, then **one** `POST /submit`. Branching is which probes run, not a different command.

```mermaid
flowchart LR
  E[Entry] --> M{Matcher}
  M -->|fail| X[Reject URL]
  M -->|ok| P[Probes if the entry needs them]
  P --> S[POST /submit]
  S -->|200| O[Snackbar then Add or Edit Episode]
  S -->|409 without podcastId| Pick[Pick series by id then POST again]
  S -->|400 / 404| Err[Send error]
```

Which probes:

| Entry | Lookup | GET podcast by name | GET podcast by id |
| --- | --- | --- | --- |
| General drop / share | **Submitter or Curator** | no | only if POST 409 |
| Add Podcast | **Submitter or Curator** (series picker **Curator** only) | if Save needs a name | if lookup or name is ambiguous |
| Submit to this page | **Curator only** — after page id (`canSubmitUrlForPodcast`; attach to existing catalogue row, not general ingest) | yes — must already exist | no (confirm dialog instead) |

### General drop / share — signed out / not Curator (D1)

```mermaid
flowchart LR
  U[Valid URL] --> S["POST { url } — Worker D1"]
```

No `GET /submit/lookup`. Overlay: *Drop episode link to submit* (never the two-target podcast-page cards).

### General drop / share — Curator

```mermaid
flowchart LR
  U[Valid URL] --> L[GET /submit/lookup]
  L -->|known unique or unknown podcast-service| S["POST { url }"]
  L -->|unknown streaming| P[POST /submit/prepare]
  P -->|podcastName| Sn["POST { url, podcastName }"]
  P -->|prepare error| X[Abort — snack]
  L -->|lookup error| S
```

### URL-only (Add Podcast known / unknown podcast-service)

```mermaid
flowchart LR
  U[Valid URL] --> L{Lookup?}
  L -->|known or unknown podcast-service| S["POST { url }"]
```

### Add Podcast when Series is in play

```mermaid
flowchart TD
  L[GET /submit/lookup]
  L -->|unknown streaming + typed name| N[GET /podcast/name]
  L -->|ambiguous| I[GET /podcast/id then picker]
  N -->|200| Sid["POST { url, podcastId }"]
  N -->|404| Sname["POST { url, podcastName }"]
  N -->|409| I
  I -->|pick| Sid
  I -->|cancel| Stop[Stay on form]
```

### Submit to this page

```mermaid
flowchart TD
  N[GET /podcast/pageName — must have id]
  N -->|404 / cancel| Stop[Do not create]
  N -->|200 page id| L[GET /submit/lookup]
  L -->|known other series| C{Yes?}
  C -->|No| Stop
  C -->|Yes| Spage["POST { url, page podcastId }"]
  L -->|same / unknown / ambiguous / error| Spage
```

### Submit to this news outlet or TV show

```mermaid
flowchart TD
  H["Hub menu: Submit Url for News Outlet / TV Show"] --> D["Submit dialog (URL only, target shown)"]
  D --> G["GET /newsorganisation/{name} or /tvshow/{name}"]
  G -->|404 / 409 ids / error| Stop[Do not send]
  G -->|200 id| P["POST { url, parentKind, parentId, parentName }"]
```

### After a successful POST

```mermaid
flowchart LR
  S[POST 200] --> SB[Snackbar]
  SB -->|Created| AE[Add Episode]
  SB -->|Enriched or AlreadyExists| EE[Edit Episode]
  AE -->|new series| AP[Add Podcast defaults]
  SB -->|News / TV, Curator| CR["Review: /news or /tv/{parent}/{short id}"]
  SB -->|News / TV, Curator| CE[Edit News Report / Edit TV Episode]
  SB -->|Film, Curator| FR["Review: /film/{name}/{Film short id}"]
  SB -->|Film, Curator| FE[Edit Film]
```

News reports and TV episodes (`contentKind` `NewsReport` / `TvShowEpisode`) get **Review** + **Edit** when the
actor is a Curator, `playableId` is a guid, and the outcome is Created, Enriched or EpisodeAlreadyExists
(`submittedCataloguePlayableReview`). Films (`Film`) get the same **Review** + **Edit**: Edit opens the Edit Film
dialog (PATCH `/film/{id}`, never a title: renames are admin-only), and Review goes to `/film/{name}/{Film short id}`,
where the name is the film's own (from the dialog, else `GET /film/{id}`, else search), never the hub's.

- **Review** goes to `/news/{outlet}/{short id}` or `/tv/{show}/{short id}` (`cataloguePlayableCommands`, base-64 short id of `playableId`). The hub
  menu passes the outlet / show name to the snackbar. The toolbar path has no parent name, so
  `CataloguePlayableParentService` asks the curator `GET /newsreport/{id}` / `/tvshowepisode/{id}` (fresh, works
  before the search indexer has the item), then falls back to the search `getPlayableById` lookup.
- **Edit** opens the news report or TV episode edit dialog (see
  [Series hubs](series-hub-redirect.md#news-report-and-tv-episode-edit)). After saving, a second snackbar offers Review.

## What each response does

| Call | Response | Next |
| --- | --- | --- |
| **GET `/submit/lookup`** | `known: true` | Add Podcast: URL-only POST; Series read-only via `submitKnownCatalogueLabel` (Film / TV / News labels, or `Series: {podcastName}`). General drop: URL-only POST. Page drop: if **other** `podcastId` → confirm; if **same** → POST to page; Film/TV/News without a podcast id skip the other-podcast confirm. |
| | `known: false`, `kind: podcast-service` | Add Podcast / general drop: URL-only POST. Page drop: POST to page (no picker). |
| | `known: false`, `kind: streaming` | Add Podcast Curator: Series picker. General drop / public Add Podcast: use extracted `podcastName` on POST when present (no picker). Page drop: POST to page. |
| | `ambiguous: true` + `podcastIds` | Add Podcast: load ids, picker, then POST with chosen id. Page drop: **ignore picker**, POST to page. |
| | `kind: unrecognised` or 400 | Reject URL. |
| | error / 500 | Add Podcast: fall back to host class (`submitSeriesUiFromLookup`). Page drop: still POST to page. |
| **GET `/podcast/{name}`** | 200 one row | Attach `podcastId`. |
| | 404 | Name-only create (**Add Podcast** only). Page attach treats 404 as error (do not create). |
| | 409 UUID list | Load each id, curator picks. |
| **POST `/submit`** | 200, `episode: Created` | Snackbar **Edit** → **Add Episode** (podcast name frozen). If `podcast: Created` → then **Add Podcast** defaults. |
| | 200, `Enriched` / `EpisodeAlreadyExists` | **Edit Episode**. |
| | 409 UUID list and **no** `podcastId` on the request | Same picker as name conflict, then POST again with `podcastId` + same `url`. |
| | 400 / 404 | Send-dialog error. 404 = missing `podcastId`. |

## Entry points

### Add Podcast (toolbar)

Curator Series field is driven by lookup (`submitSeriesUiFromLookup` / `submitDialogResult`). Public users never see Series.

1. **Submitter or Curator:** debounced `GET /submit/lookup` after a valid parsed URL. Signed-out never calls lookup (`shouldCallSubmitUrlLookup`).
2. Curator Save waits until lookup finished for **this** href (`submitSaveReady`). Non-Curator Save needs a valid URL only.
3. Known unique → POST `{ url }` only (never leftover `podcastName`). Series line is read-only via `submitKnownCatalogueLabel` (Film / TV:{parent} / News:{parent}, or `Series: {podcastName}`).
4. Unknown podcast-service → POST `{ url }` only (platform metadata creates the show).
5. Unknown streaming + typed name → `GET /podcast/{name}` then POST with id or name.
6. Ambiguous lookup → `GET /podcast/{id}` for each id, picker, then POST with chosen id.

### General drop and share

Homepage (and share-target). Overlay: *Drop episode link to submit* (never the two-target podcast-page cards).

1. Matcher. **`GET /submit/lookup` when Submitter or Curator.** Signed-out persist `{ url }` to D1.
2. Curator + podcast-service (Spotify / Apple / YouTube): persist `generalDropSeries(lookup)` → `{ url }` (known unique or unknown).
3. Curator + streaming (BBC, Netflix, Prime, Vimeo, iPlayer, Internet Archive, …): after lookup, `POST /submit/prepare` extracts `podcastName` (and caches StreamMeta); persist `{ url, podcastName }`. No Series picker on the homepage.
4. Lookup error / no extracted name / not Curator → `{ url }` only. POST 409 still opens the name picker only when a name was sent.

### Submit to this podcast (page drop)

**Curator only** (`canSubmitUrlForPodcast`) — podcast route only. Page attach sends `POST { url, podcastId }` for an **existing** catalogue row; that is curation (`curate`), not the Submitter general-ingest path. Overlay copy: *Link this episode to the podcast shown on this page.*

1. `GET /podcast/{name}` via `resolveSeriesForAttach` — must already exist (`podcastId` required).
2. `GET /submit/lookup`.
3. `pageDropPlan`: other series → confirm (*This URL is already on {other}. Submit to {page} anyway?*). Only explicit Yes continues.
4. Always POST `{ url, podcastId }` of the **page**. Lookup never replaces the page id. Ambiguous lookup does not open the 409 picker.

Same confirm when the **podcast-page submit dialog** attaches to the page with an empty Series field.

### Submit to this news outlet or TV show (hub menu)

**Curator only**, behind `environment.catalogueParentCuration.submit`. It is on in every environment now that [RPP #1054](https://github.com/cultpodcasts/RedditPodcastPoster/pull/1054) (SubmitUrl accepts this parent target) and the Worker change (Api #176) are merged. `/news/{name}` and `/tv/{name}` only.

1. The submit dialog opens in URL-only mode, titled *Submit URL for News Outlet* / *TV Show*, with the target shown under the URL (`SubmitPodcastDialogData.target`).
2. `probeParentByName(hub, name)`: `GET /newsorganisation/{name}` or `/tvshow/{name}` (curate). 200 gives the id. 404, a 409 guid array, or any other error sends nothing and shows a snackbar.
3. `POST /submit` with `submitParentPostBody`: `{ url, parentKind: "NewsOrganisation" | "TvShow", parentId, parentName }`. **No `podcastId` / `podcastName`**, and a 409 never opens the podcast name picker.

Contract asked of RPP `SubmitUrl` in [#1054](https://github.com/cultpodcasts/RedditPodcastPoster/pull/1054) (the Worker forwards the body unchanged):

- Parent fields present → attach to that news outlet / TV show by `parentId` (`parentName` is a check and a log aid). Never create a podcast.
- 200 with the usual SubmitUrl response (`contentKind` `NewsReport` / `TvShowEpisode`, playable id). Existing URL → the usual already-exists result.
- 404 when `parentId` is not a `parentKind` row; 400 for an unknown `parentKind` or both parent and podcast fields.
- Worker follow-up (Api repo, `src/submit.ts`): `hasSeriesAttachTarget` must count `parentKind` / `parentId` as an attach target, in step with #1054.

Without that backend Azure ignores the unknown fields, and a YouTube URL with no podcast match would create a new podcast. That is why the item had to stay flagged off until #1054 was live.

### Add Episode / Edit Episode

Not a submit-URL entry. They open **after** POST from the origin snackbar (`postSubmitEpisodeDialog`). Add Episode does **not** pick a series. Extra service URLs/images belong on that form.

### Post-submit `contentKind`

Azure may return `contentKind` plus optional podcast Cosmos ids. Vocabulary lives on `catalogue-playable-kind.enum.ts`. **Film** is Film (not Movie). Film is not a parent.

| Predicate | True for | Used for |
|-----------|----------|----------|
| `isCataloguePlayableKindValue` | All four playables, **including** `Episode` | Wire membership |
| `isNonPodcastPlayableKind` | `TvShowEpisode` / `Film` / `NewsReport` (`Episode` is **false**) | Catalogue snackbar copy; block `/episodes/{podcastId}/{episodeId}` Review |

```mermaid
flowchart TD
  K[contentKind] --> W{isCataloguePlayableKindValue}
  W -->|no| Other[parents / Movie / missing]
  W -->|yes| E{Episode?}
  E -->|yes| Pod[podcast snackbar and UUID Review]
  E -->|no| Cat[TV / Film / News copy; no podcast Review]
```

`canReviewSubmittedEpisode` is false when `isNonPodcastPlayableKind` is true, even if ids look like UUIDs. News / TV
Review + Edit use `submittedCataloguePlayableReview` and `playableId` instead (see [After a successful POST](#after-a-successful-post)).

## Sequence: Add Podcast, unknown streaming + typed name

```mermaid
sequenceDiagram
  actor Curator
  participant UI as Add Podcast
  participant W as Worker
  participant Az as api-infra

  Curator->>UI: paste URL
  UI->>W: GET /submit/lookup?url=
  W->>Az: GET /api/SubmitUrl?url=
  Az-->>W: 200 known false kind streaming
  W-->>UI: show Series picker
  Curator->>UI: Save with name
  UI->>W: GET /podcast/{name}
  W->>Az: GET podcast by name
  alt unique
    Az-->>UI: 200 id
    UI->>W: POST /submit url + podcastId
  else missing
    Az-->>UI: 404
    UI->>W: POST /submit url + podcastName
  else many names
    Az-->>UI: 409 ids
    UI->>W: GET /podcast/{id} each
    Curator->>UI: pick
    UI->>W: POST /submit url + podcastId
  end
  Az-->>UI: 200 episode Created / Enriched / ...
```

## Sequence: Submit to this page, URL already on another series

```mermaid
sequenceDiagram
  actor Curator
  participant UI as Page drop
  participant W as Worker
  participant Az as api-infra

  Curator->>UI: drop on Submit to page
  UI->>W: GET /podcast/{pageName}
  Az-->>UI: 200 page podcastId
  UI->>W: GET /submit/lookup?url=
  Az-->>UI: 200 known true other podcastId
  UI->>Curator: confirm other series
  alt No / dismiss
    UI-->>Curator: stop
  else Yes
    UI->>W: POST /submit url + page podcastId
    Az-->>UI: 200
  end
```

## Key files

| Path | Role |
|------|------|
| `src/app/catalogue-playable-kind.enum.ts` | Four playable wire values; `isCataloguePlayableKindValue` vs `isNonPodcastPlayableKind` |
| `src/app/submit-ingest-ux.ts` | General drop body, page-drop plan, post-submit dialog kind, podcast Review gate |
| `src/app/submit-series.util.ts` | Add Podcast Series UI + Save plan + POST body |
| `src/app/submit-series-conflict.ts` | Name probe, attach, 409 picker, other-series confirm |
| `src/app/submit-url-contract.ts` | Copied case table from Api `tests/fixtures/submit-url-contract.ts` |
| `src/app/submit-url-flows.business-rules.spec.ts` | One Vitest per fixture case; asserts client requests match the table |
| `e2e/submit-url-flows/fake-api.ts` | Thin adapter over the same fixture (lookup/POST/auth) |
| `src/app/submit-url-lookup.service.ts` | `GET /submit/lookup` |
| `src/app/submit-podcast/` | Add Podcast dialog |
| `src/app/send-podcast/` | `POST /submit` + 409 retry |
| `src/app/app.component.ts` | Drop overlay |
| `src/app/podcast-api/` | Page submit dialog attach |
| `src/app/series-hub-menu/` | News / TV hub menu: submit to the outlet or show, edit, rename |
| `src/app/submit-parent-target.interface.ts` | `{ parentKind, parentId, parentName }` POST target |
| `src/app/submit-url-origin-response-snackbar/` | Created / Enriched / already exists → episode dialogs; news / TV Review + Edit |
| `src/app/catalogue-playable-parent.service.ts` | Parent name for a toolbar news / TV Review |

## Overlay layout

Podcast-page overlay keeps **exactly two** targets (`CHROME-DOCK-DROP`). Do not add a third drop zone for warnings; the other-series check is a **dialog after drop**.

## Staged submissions (S13, website #756 / RPP #1211)

Rollout (RPP #1687, 20 Dec 2026): the website pieces below are merged. The server flag is still off everywhere until the flip (RPP #1954, Jon merges); the smoke checklist is on RPP epic #1211 and Jon runs it after RPP, Api and website are deployed, in that order. Deployment state was not checked for this doc.

Behind the server flag `submitStaging:Enabled` (default **off**). With it off the server never returns `staged`, so none of this shows and the flows above are unchanged, with one exception: a SupervisedCurator's Submit URL is refused (400, RPP #2022).

- **Opt in:** `SendPodcastComponent` adds `X-Submit-Staging: 1` to `POST /submit` only for a signed-in SupervisedCurator, or a Submitter who is neither Curator nor Admin (`stagedSubmitHeaders`, website #958). An admin or full curator sends none, so their Submit URL adds at once. Nothing is sent signed out (that is D1), or before the roles are known (the server decides). With the flag on, Azure also stages every submit from a token without `curate`, and every submit from a `curate:supervised` token (with or without `curate`, RPP #2022), whatever the header says (RPP #1864), so the header is only an opt-in for a full Curator, and the site does not use it. A supervised curator's submit is recorded as supervised, and is refused (400, nothing written) when staging is off or when the submit would not be staged (the link is already in the catalogue or would enrich an item). The Worker forwards the header only when it is exactly `1` (Api #391; contract cases 8-13 in `submit-url-contract.ts`, `submitUrlStagedCases`).
- **Outcome:** `200 { staged: { id, kind, confidence } }` is a command acknowledgement (CQRS), not a success body: `isStagedAcknowledgement` tells it from the pre-staging `{ success }` body. The dialog closes with `submitted: false` (nothing is in the catalogue yet, so no "Podcast Sent!") and `StagedSubmissionLauncher.afterStagedSubmit` runs: a user with the **Curator** role gets the Add dialog, anyone else a "Submitted for review." snackbar. A full curator's Submit URL is not staged, so it adds at once; they reach the Add dialog through **Resume** on a pending item.
- **Add dialog:** `add-staged-submission-dialog` GETs `/staged-submissions/{id}` (read model `StagedSubmissionDto`, carries `etag`), then `POST /staged-submissions/{id}/commit` with `If-Match: <etag>` and `{ kind, parent, edits?, languageDecision?, identityDecision? }`, or `POST .../discard` with an optional reason. Rules are in `staged-submission.util.ts` and pinned by `staged-submission.business-rules.spec.ts`.
  - Kind picker: Film / TV episode / News report / Podcast episode, preselected to the guess. **Low confidence** (or no guess) preselects **Podcast episode** with a visible Low chip (Jon, Q7). A Spotify or Apple link with an unknown owner preselects Podcast episode.
  - Parent per kind: find an existing one by exact name (the same probes as the Series picker) or create a new one with the name prefilled (draft proposal, else owner title, else scraped show name). A film has no parent.
  - R2 steering (Jon's hard rules, RPP #1687): an unknown owner can be claimed by a new news organisation or TV show in the same dialog. The owner id is a read-only line; there is **no index-all control** and a note says auto-indexing stays off; YouTube claims the **channel only** (no playlist). The commit body carries only a draft name, never an indexing field.
  - A commit refused because a podcast or another parent already claims the owner (`PodcastOwnsOwner` / `ParentOwnsOwner` in the refusal message) shows the owner and, for a podcast, a **Move to TV show** link (to search the owner, where Edit Episode has Move to TV show).
  - **Supervised curator:** Add never commits. It sends an item they staged themselves to supervisor review; on another person's item it is refused (403, RPP #2022).
  - **Close** keeps the item pending (14-day expiry): snackbar "Saved as pending" with **Resume**, which reopens the dialog on the same item (a fresh GET, so a current ETag). **Discard** takes an optional reason; a `supervisorCreates` pick is discarded only by a supervisor or admin.
- **Faked-API e2e:** `e2e/staged-add-dialog.spec.ts` (catalogue config): stage then commit per kind, steer to a new parent, claimed owner, close then resume, discard, flag off.

## Pending submissions page (S14, website #757 / RPP #1211)

`/pending` (`PendingSubmissionsComponent`, lazy, `hasRoleGuard` for Curator, SupervisedCurator, Submitter, Supervisor, Admin) lists every staged item still waiting. Same server flag as above: with it off `GET /staged-submissions` answers 404 and the page shows an empty list (never an error). Rules live in `src/app/pending-submissions.util.ts`, pinned by `pending-submissions.business-rules.spec.ts`.

- **Entry points:** a Curator finds **Pending submissions** in the **Curate** menu and an Admin in the **Admin** menu; a Submitter, SupervisedCurator or Supervisor who is neither gets it at the top level of the profile menu. The S13 snackbar "Saved as pending: Resume" is unchanged.
- **List:** `GET /staged-submissions` (query; scopes `curate curate:supervised submit`, the server decides the view: a Submitter's list is always their own, a curator's is every item). Only Staged, AwaitingSupervisorReview and Committing items are shown (Committed and Discarded are kept 7 days server-side for audit, never listed), newest first. Row: status chip, best guess (kind and confidence, reasons on hover), source (Website or Discovery), title and URL, **Created** and **Expires** in UK time (`ukDateTime`, Europe/London, from the UTC `Z` wire value), and a supervisor's last return reason. A list item omits `scraped.description`.
- **Submitter line** (RPP #1867): the read model carries `submittedBy { subject, permission, displayName? }` (the opaque Auth0 subject, the name set for that person if any, and the permission it submitted under: Curator, Supervised curator or Submitter), sent only to callers who read any subject's items (`curate`, `curate:supervised`, `supervise`). `canSeeSubmitter` shows it for Curator, SupervisedCurator, Supervisor and Admin roles; a Submitter-only caller sees only their own items and never receives it. The line shows `displayName`; without one it shows the shortened id (for example "Google user …1962"), with the full id on hover (website#977). An item with no `submittedBy` shows "Unknown".
- **Resume** (Curator or SupervisedCurator, Staged items) opens the S13 Add dialog through `StagedSubmissionLauncher.open` (a fresh GET, current ETag). A SupervisedCurator's Add works only on an item they staged themselves (403 otherwise, RPP #2022) and sends it to supervisor review; the list is fetched again after a commit or discard, not after Close. **Discard** takes an optional reason (Submitter: their own; curators: any), except that a `supervisorCreates` pick is discarded only by a supervisor or admin. Commands acknowledge, then the page GETs the list again (CQRS): the command response is never bound as the item.
- **Supervisor review:** a Supervisor or Admin (never a SupervisedCurator, even holding `supervise`) sees **Approve** and **Return** on an AwaitingSupervisorReview item. `POST /staged-submissions/{id}/approve` and `/return` carry the item's `etag` as `If-Match` (scopes `supervise admin`); Return needs a reason. A stale ETag (412) says the item changed and reloads the list. RPP #1867 and Api#406 added `supervise` to the server and Worker read scopes (list and GET), so a supervisor holding only `supervise` can read the queue server-side. Not verified end to end: `STAGED_READ_SCOPE` in `pending-submissions.util.ts` still asks Auth0 for `curate curate:supervised submit` (no `supervise`), so check a supervise-only account on preview.
- **Add all high-confidence** (full curators only; a SupervisedCurator gets 403, RPP #2022): the button counts Staged **Discovery** items whose guess is **High**; Medium and Low (and Website items) stay listed for a normal Add. It confirms first ("writes to the catalogue"), then `POST /staged-submissions/commit-high-confidence` (no body, scope `curate`) answers one outcome per item `{ stagedSubmissionId, outcome?, committed, skipped, reason? }`: Added, Left staged (skipped, with the server's reason, e.g. kind or parent not settled) or Not added. The list is fetched again afterwards.
- **Discovery:** with the flag on a discovery submit can answer `message: "Staged"` with `stagedSubmissionId` per result (and the same field on `POST /discovery-curation/submit-outcome`). `DiscoverySubmitComponent` closes with `stagedSubmissionIds`; the discovery page's snackbar says how many are staged and its action is **Resume** (one item, opens the Add dialog) or **Pending** (several, goes to `/pending`). With the flag off no result is staged and the snackbar is unchanged.
- **Duplicates:** a repeat staged POST of the same link by the same subject (or by a curator for another subject's item) answers the same `{ staged }` acknowledgement, so the Add dialog opens on the existing item. A `submit`-only caller whose link another submitter already staged gets 409 `{ message: "This link is already awaiting review." }` and that message is shown (`submitUrlAlreadyAwaitingReviewMessage`). The lookup `staged` / `owner` fields (RPP #1851) are typed in `submit-url-lookup.interface.ts` and not consumed by the UI yet.
- **Types:** `@cultpodcasts/contracts` (`^0.3.4`) supplies `StagedSubmissionDto` (with `submittedBy`), `StagedSubmissionCommitRequest` and `StagedSubmissionCommitOutcomeDto`. The submit acknowledgement, the bulk outcome row (`StagedBulkItemOutcome`, an anonymous object in RPP) and `StagedSubmitterName` (`displayName`, in contracts from 0.4) are written by hand in `staged-submission.interface.ts`.
- **Faked-API e2e:** `e2e/pending-submissions.spec.ts` (catalogue config; shared fake in `e2e/pending-submissions-fake.ts`): list, flag off, Curate menu, resume, close, discard, duplicate staged (Curator and Submitter), Submitter view, supervisor approve and return, add-all-high-confidence. `e2e/pending-submissions.tour.spec.ts` records the page as a video (`test-results`, gitignored).
