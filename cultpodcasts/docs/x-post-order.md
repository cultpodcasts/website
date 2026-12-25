# X posting order admin page (#815)

Route `/x-post-order`, **Admin only** (`hasRoleGuard` with `roles: ["Admin"]`; a Curator is sent to `/unauthorised`). The Admin menu links to it. Slice S4 of RedditPodcastPoster #1947 (budgeted X posting); the routes are RPP #1990 / PR #1998 (`docs/budgeted-x-posting.md`, "S2 curator order routes").

Contract, `admin` scope: `GET /x-post-order` -> `XPostOrderResponse { items: [{ id, kind, rank }], updatedUtc? }` (empty list when nothing is stored); `PUT /x-post-order` with `XPostOrderUpdateRequest { items: [{ id, kind }] }` (first item posts first) answers an empty 202 or a 400 `{ error }`. At most 100 items; a repeated id keeps its first position; every id must be in the current eligible set with a matching kind, else 400 and nothing is stored; an empty list clears the order. After the 202 the page GETs and binds that body (CQRS).

- **Eligible queue (#827).** `GET /x-post-queue` (RPP #2035, Worker Api#447): `{ items: [{ id, kind, title, parentName, release, reason: "Hero"|"Release", fitsTodaysBudget }] }`, in default order. Merge order: RPP #2035, Api#447, then the website.
- The page lists the queue in the order posting follows: heroes first, then the saved items, then the rest, newest first. With nothing saved it is labelled **Default order** and shows the budget forecast; the forecast describes the default order only, so it is hidden once an order is saved or the list is changed.
- Reorder with the up/down buttons or the drag handle (heroes reorder among themselves only). **Save order** stores the first 100 listed items, so only those can be arranged (website #847): nothing moves below the 100th place, moving an item up from below it puts it in 100th place, and the rest are always shown in the default order, as a reload shows them. **Clear order** (confirm) PUTs an empty list at once.
- **Stale entries.** Saved ids no longer in the queue are counted on the page and left out by the next save. On a 400 the page keeps the draft, shows the server message, flags the row it names and offers **Drop this entry**.
- Dirty state, **Discard changes**, an unsaved-changes route guard (`unsavedChangesGuard`) and a `beforeunload` prompt.
- DTOs are local (`x-post-order.service.ts`): `@cultpodcasts/contracts` 0.3.7 does not carry them; switch to the contract import when it does.
- The Api Worker proxies these routes.
- Tests: `src/app/x-post-order/*.spec.ts`, `e2e/x-post-order.spec.ts` (catalogue config).
