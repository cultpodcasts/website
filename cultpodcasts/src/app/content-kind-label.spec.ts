import { describe, expect, it } from "vitest";
import { CataloguePlayableKind } from "./catalogue-playable-kind.enum";
import {
  catalogueSubmitOutcomePhrase,
  contentKindIcon,
  contentKindLabel,
  playableCuratorActionLabel,
  playablePublishSubjectNoun,
  sendingBusyTitle,
} from "./content-kind-label";

describe("content kind labels", () => {
  it("names the public kinds", () => {
    expect(contentKindLabel(CataloguePlayableKind.Episode)).toBe("Podcast");
    expect(contentKindLabel(CataloguePlayableKind.TvShowEpisode)).toBe("TV");
    expect(contentKindLabel(CataloguePlayableKind.Film)).toBe("Film");
    expect(contentKindLabel(CataloguePlayableKind.NewsReport)).toBe("News");
  });

  it("does not map Movie and leaves unknown kinds unchanged", () => {
    expect(contentKindLabel("Movie")).toBe("Movie");
    expect(contentKindLabel("TvShow")).toBe("TvShow");
  });
});

describe("sendingBusyTitle", () => {
  it("stays Sending until a catalogue kind is known", () => {
    expect(sendingBusyTitle(undefined)).toBe("Sending");
    expect(sendingBusyTitle(null)).toBe("Sending");
    expect(sendingBusyTitle("")).toBe("Sending");
    expect(sendingBusyTitle("Movie")).toBe("Sending");
  });

  it("uses the search and badge labels once the kind is known", () => {
    expect(sendingBusyTitle(CataloguePlayableKind.Episode)).toBe("Sending Podcast");
    expect(sendingBusyTitle(CataloguePlayableKind.Film)).toBe("Sending Film");
    expect(sendingBusyTitle(CataloguePlayableKind.NewsReport)).toBe("Sending News");
    expect(sendingBusyTitle(CataloguePlayableKind.TvShowEpisode)).toBe("Sending TV");
    expect(sendingBusyTitle("TvShow")).toBe("Sending TV");
  });
});

describe("catalogueSubmitOutcomePhrase", () => {
  it("matches podcast snackbar verbs for Created, already exists, Enriched, and Ignored", () => {
    expect(catalogueSubmitOutcomePhrase("Created")).toBe("created");
    expect(catalogueSubmitOutcomePhrase("EpisodeAlreadyExists")).toBe("already exists");
    expect(catalogueSubmitOutcomePhrase("Enriched")).toBe("enriched");
    expect(catalogueSubmitOutcomePhrase("Ignored")).toBe("ignored");
  });

  it("falls back to saved for other outcomes", () => {
    expect(catalogueSubmitOutcomePhrase(undefined)).toBe("saved");
    expect(catalogueSubmitOutcomePhrase("PodcastRemoved")).toBe("saved");
  });

  it("composes TV / Film / News copy without using Episode created", () => {
    expect(`${contentKindLabel("TvShowEpisode")} ${catalogueSubmitOutcomePhrase("Created")}.`).toBe("TV created.");
    expect(`${contentKindLabel("Film")} ${catalogueSubmitOutcomePhrase("Enriched")}.`).toBe("Film enriched.");
    expect(`${contentKindLabel("NewsReport")} ${catalogueSubmitOutcomePhrase("Ignored")}.`).toBe("News ignored.");
  });
});

describe("playablePublishSubjectNoun", () => {
  it("matches publish snackbar nouns", () => {
    expect(playablePublishSubjectNoun(CataloguePlayableKind.Episode)).toBe("Episode");
    expect(playablePublishSubjectNoun(CataloguePlayableKind.Film)).toBe("Film");
    expect(playablePublishSubjectNoun(CataloguePlayableKind.NewsReport)).toBe("News Report");
    expect(playablePublishSubjectNoun(CataloguePlayableKind.TvShowEpisode)).toBe("TV Episode");
    expect(playablePublishSubjectNoun(undefined)).toBe("Episode");
  });
});

describe("playableCuratorActionLabel", () => {
  it("matches edit-dialog titles for Edit and Post", () => {
    expect(playableCuratorActionLabel(CataloguePlayableKind.Episode, "Edit")).toBe("Edit Episode");
    expect(playableCuratorActionLabel(CataloguePlayableKind.Film, "Edit")).toBe("Edit Film");
    expect(playableCuratorActionLabel(CataloguePlayableKind.NewsReport, "Edit")).toBe("Edit News Report");
    expect(playableCuratorActionLabel(CataloguePlayableKind.TvShowEpisode, "Edit")).toBe("Edit TV Episode");
    expect(playableCuratorActionLabel(CataloguePlayableKind.Film, "Post")).toBe("Post Film");
    expect(playableCuratorActionLabel(CataloguePlayableKind.NewsReport, "Post")).toBe("Post News Report");
    expect(playableCuratorActionLabel(CataloguePlayableKind.TvShowEpisode, "Post")).toBe("Post TV Episode");
    expect(playableCuratorActionLabel(undefined, "Post")).toBe("Post Episode");
  });
});

describe("contentKindIcon", () => {
  it("uses the search-suggestion icons for TV, news and film", () => {
    expect(contentKindIcon(CataloguePlayableKind.TvShowEpisode)).toBe("live_tv");
    expect(contentKindIcon(CataloguePlayableKind.NewsReport)).toBe("newspaper");
    expect(contentKindIcon(CataloguePlayableKind.Film)).toBe("movie");
  });

  it("has no icon for podcast episodes, an absent kind or an unknown kind", () => {
    expect(contentKindIcon(CataloguePlayableKind.Episode)).toBeUndefined();
    expect(contentKindIcon(undefined)).toBeUndefined();
    expect(contentKindIcon(null)).toBeUndefined();
    expect(contentKindIcon("Movie")).toBeUndefined();
  });
});
