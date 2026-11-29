import { CataloguePlayableKind } from "./catalogue-playable-kind.enum";

export function contentKindLabel(kind: string): string {
  switch (kind) {
    case CataloguePlayableKind.Episode:
      return "Podcast";
    case CataloguePlayableKind.TvShowEpisode:
      return "TV";
    case CataloguePlayableKind.NewsReport:
      return "News";
    case CataloguePlayableKind.Film:
      return "Film";
    default:
      return kind;
  }
}

/**
 * Submit busy-dialog title. "Sending" until a catalogue kind (or identity classifier
 * target) is known, then the same words search and badges use: Podcast, TV, Film, News.
 * An unknown kind stays "Sending".
 */
export function sendingBusyTitle(kind: string | null | undefined): string {
  const label = sendingKindLabel(kind);
  return label ? `Sending ${label}` : "Sending";
}

function sendingKindLabel(kind: string | null | undefined): string | undefined {
  switch (kind) {
    case CataloguePlayableKind.Episode:
    case CataloguePlayableKind.TvShowEpisode:
    case CataloguePlayableKind.NewsReport:
    case CataloguePlayableKind.Film:
      return contentKindLabel(kind);
    case "TvShow":
      return contentKindLabel(CataloguePlayableKind.TvShowEpisode);
    default:
      return undefined;
  }
}

/**
 * Material icon for a non-podcast playable, the same icons search suggestions use (TV `live_tv`,
 * news `newspaper`, film `movie`). Undefined for a podcast episode or an absent/unknown kind.
 */
export function contentKindIcon(kind: string | null | undefined): string | undefined {
  switch (kind) {
    case CataloguePlayableKind.TvShowEpisode:
      return "live_tv";
    case CataloguePlayableKind.NewsReport:
      return "newspaper";
    case CataloguePlayableKind.Film:
      return "movie";
    default:
      return undefined;
  }
}

/**
 * Noun for curator publish snackbars / dialog titles: Episode, Film, News Report, TV Episode.
 */
export function playablePublishSubjectNoun(kind: string | null | undefined): string {
  switch (kind) {
    case CataloguePlayableKind.Film:
      return "Film";
    case CataloguePlayableKind.NewsReport:
      return "News Report";
    case CataloguePlayableKind.TvShowEpisode:
      return "TV Episode";
    default:
      return "Episode";
  }
}

/**
 * Curator overflow labels for Edit / Post / Delete on playable pages and outgoing rows.
 * Matches edit-dialog titles: Episode, Film, News Report, TV Episode.
 */
export function playableCuratorActionLabel(
  kind: string | null | undefined,
  action: "Edit" | "Post" | "Delete",
): string {
  return `${action} ${playablePublishSubjectNoun(kind)}`;
}

/** Catalogue snackbar verb after POST /submit. Unknown outcomes stay “saved”. */
export function catalogueSubmitOutcomePhrase(episode: string | undefined): string {
  switch (episode) {
    case "Created":
      return "created";
    case "EpisodeAlreadyExists":
      return "already exists";
    case "Enriched":
      return "enriched";
    case "Ignored":
      return "ignored";
    default:
      return "saved";
  }
}
