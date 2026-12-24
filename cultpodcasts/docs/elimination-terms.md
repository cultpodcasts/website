# Elimination terms admin page (#811)

Route `/elimination-terms`, **Admin only** (`hasRoleGuard` with `roles: ["Admin"]`; a Curator is sent to `/unauthorised`). The Admin menu links to it. Calls use the `admin` scope: `GET /elimination-terms` -> `{ terms }`, `POST /elimination-terms` `{ term }` and `DELETE /elimination-terms/{term}` (URL-encoded) answer an empty 202, after which the page GETs the list and binds that body (CQRS). Server rules and behaviour: RedditPodcastPoster `docs/elimination-terms.md` (#1975); Worker proxy: Api#427.

- A term drops an episode at **index time** when its title or description contains it (case-insensitive). Indexing also marks recent stored episodes that match as removed (podcasts, TV shows and news), and deleting the term does not restore them. Services pick a change up on their next start.
- Add asks for confirmation, showing the term as it will be stored. A command failure is reported from the command only; a failed re-GET afterwards shows the load error.
- Inline validation mirrors the server (`elimination-terms.util.ts`): trimmed and lower-cased, 3 to 100 characters, no `.`/`..`, `/`, `\` or control characters, no duplicate, at most 500. A blocked action shows its reason beside the button (`disabledInteractive`, no silent disabled button).
- A 409 (list changed concurrently) or any failure shows an error snackbar and re-GETs the list.
- Tests: `src/app/elimination-terms/*.spec.ts`, `e2e/elimination-terms.spec.ts` (catalogue config).
