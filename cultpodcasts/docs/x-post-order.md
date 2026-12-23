# X posting order admin page (#815)

Route `/x-post-order`, **Admin only** (`hasRoleGuard` with `roles: ["Admin"]`; a Curator is sent to `/unauthorised`). The Admin menu links to it. Slice S4 of RedditPodcastPoster #1947 (budgeted X posting); the routes are RPP #1990 / PR #1998 (`docs/budgeted-x-posting.md`, "S2 curator order routes").

Contract, `admin` scope: `GET /x-post-order` -> `XPostOrderResponse { items: [{ id, kind, rank }], updatedUtc? }` (empty list when nothing is stored); `PUT /x-post-order` with `XPostOrderUpdateRequest { items: [{ id, kind }] }` (first item posts first) answers an empty 202 or a 400 `{ error }`. At most 100 items; a repeated id keeps its first position; every id must be in the current eligible set with a matching kind, else 400 and nothing is stored; an empty list clears the order. After the 202 the page GETs and binds that body (CQRS).

- **Stale entries.** GET can return entries that are no longer eligible (tweeted, aged out) but PUT rejects them. On a 400 the page keeps the draft, shows the server message, flags the row the message names (`Item '<id>' ...`) and offers **Drop this entry**. Nothing is dropped silently.
- **No eligible-queue read yet.** The page manages the ids GET returns, reorders them (keyboard-accessible up/down buttons; drag via the handle) and adds by id with a kind. A follow-up read route listing the eligible items (with titles) is needed to pick items instead of pasting ids.
- Dirty state, **Discard changes**, **Clear order** (confirm, takes effect on save), an unsaved-changes route guard (`unsavedChangesGuard`) and a `beforeunload` prompt.
- DTOs are local (`x-post-order.service.ts`): `@cultpodcasts/contracts` 0.3.7 does not carry them; switch to the contract import when it does.
- The Api Worker proxy for these routes is cultpodcasts/Api#432 (merge order: RPP #1998, Api#432, website #815): until it ships the page is exercised against fixtures only.
- Tests: `src/app/x-post-order/*.spec.ts`, `e2e/x-post-order.spec.ts` (catalogue config).
