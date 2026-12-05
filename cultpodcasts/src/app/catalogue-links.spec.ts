import { CatalogueParentKind } from "./catalogue-parent-kind.enum";
import { GuidService } from "./guid.service";
import {
  applyTransferredPodcastKindClose,
  catalogueParentHubCommands,
  cataloguePlayableCommands,
  reviewParentLink,
  reviewPlayableLink,
  catalogueParentLink,
  cataloguePlayableLink,
  catalogueShareUrl,
  catalogueShortPageId,
  filmPageCommands,
  isGuid,
  movedKindRedirect,
  movedSeriesHubPath,
  newsReportPageCommands,
  newsReportItemCommands,
  newsShowHubCommands,
  podcastEpisodePageCommands,
  podcastEpisodeShortIdRedirect,
  podcastEpisodeShortPageId,
  samePath,
  tvShowEpisodePageCommands
} from "./catalogue-links";
import { YOUTUBE_ALTERNATE_CONTENT_KIND } from "./youtube-alternate";

describe("catalogue links", () => {
  const guids = new GuidService();
  const id = "00112233-4455-4677-8899-aabbccddeeff";
  const item = {
    id,
    episodeTitle: "One Off",
    podcastName: "Show",
    episodeDescription: "",
    release: new Date(),
    duration: "1:00",
  };

  it("links a film to /film/ and gives it no parent", () => {
    const film = { ...item, contentKind: "Film", podcastName: "Studio" };
    expect(cataloguePlayableLink(film)).toEqual(["/film", "One Off", guids.toCatalogueShortId(id, "Film")]);
    expect(catalogueParentLink(film)).toBeNull();
  });

  it("links a TV episode under its show", () => {
    const tv = { ...item, contentKind: "TvShowEpisode" };
    expect(cataloguePlayableLink(tv)).toEqual(["/tv", "Show", guids.toCatalogueShortId(id, "TvShowEpisode")]);
    expect(catalogueParentLink(tv)).toEqual(["/tv", "Show"]);
  });

  it("links a news report under its organisation", () => {
    const news = { ...item, contentKind: "NewsReport" };
    expect(cataloguePlayableLink(news)).toEqual(["/news", "Show", guids.toCatalogueShortId(id, "NewsReport")]);
    expect(catalogueParentLink(news)).toEqual(["/news", "Show"]);
  });

  it("links a film trailer to its film page and keeps the synthetic id out of the route", () => {
    const trailer = {
      ...item,
      id: `${id}:trailer:0`,
      contentKind: "FilmTrailer",
      episodeTitle: "Synthetic Teaser",
      podcastName: "One Off",
    };
    const filmPage = ["/film", "One Off", guids.toCatalogueShortId(id, "Film")];
    expect(cataloguePlayableLink(trailer)).toEqual(filmPage);
    expect(catalogueParentLink(trailer)).toEqual(filmPage);
  });

  it("gives a film trailer no page when the film title or film id is missing", () => {
    const untitled = {
      ...item,
      id: `${id}:trailer:0`,
      contentKind: "FilmTrailer",
      episodeTitle: "Synthetic Teaser",
      podcastName: "",
    };
    const blankTitle = { ...untitled, podcastName: "   " };
    const unparsed = { ...untitled, podcastName: "One Off", id: "not-a-trailer" };
    expect(cataloguePlayableLink(untitled)).toBeNull();
    expect(catalogueParentLink(untitled)).toBeNull();
    expect(cataloguePlayableLink(blankTitle)).toBeNull();
    expect(catalogueParentLink(blankTitle)).toBeNull();
    expect(cataloguePlayableLink(unparsed)).toBeNull();
    expect(catalogueParentLink(unparsed)).toBeNull();
  });

  it("links a TV show trailer to its show hub and keeps the synthetic id out of the route (RPP #1412)", () => {
    const trailer = {
      ...item,
      id: `${id}:trailer:0`,
      contentKind: "TvShowTrailer",
      episodeTitle: "Synthetic Teaser",
      podcastName: "Synthetic Show",
    };
    expect(cataloguePlayableLink(trailer)).toEqual(["/tv", "Synthetic Show"]);
    expect(catalogueParentLink(trailer)).toEqual(["/tv", "Synthetic Show"]);
  });

  it("gives a TV show trailer no page when the show name is missing or the id is not a trailer id", () => {
    const trailer = {
      ...item,
      id: `${id}:trailer:0`,
      contentKind: "TvShowTrailer",
      podcastName: "Synthetic Show",
    };
    expect(cataloguePlayableLink({ ...trailer, podcastName: "   " })).toBeNull();
    expect(catalogueParentLink({ ...trailer, podcastName: "" })).toBeNull();
    expect(cataloguePlayableLink({ ...trailer, id: "not-a-trailer" })).toBeNull();
    expect(catalogueParentLink({ ...trailer, id: "not-a-trailer" })).toBeNull();
  });

  it("links an Also-on-YouTube card to its owning item and keeps the synthetic id out of the route", () => {
    const filmAlt = {
      ...item,
      id: `${id}:youtube-alternate:0`,
      contentKind: YOUTUBE_ALTERNATE_CONTENT_KIND,
      ownerContentKind: "Film",
      episodeTitle: "True Crime Fix",
      podcastName: "One Off",
    };
    const filmPage = ["/film", "One Off", guids.toCatalogueShortId(id, "Film")];
    expect(cataloguePlayableLink(filmAlt)).toEqual(filmPage);
    expect(catalogueParentLink(filmAlt)).toBeNull();

    const newsAlt = {
      ...item,
      id: `${id}:youtube-alternate:0`,
      contentKind: YOUTUBE_ALTERNATE_CONTENT_KIND,
      ownerContentKind: "NewsReport",
      episodeTitle: "Archive Channel",
      podcastName: "Show",
    };
    expect(cataloguePlayableLink(newsAlt)).toEqual(["/news", "Show", guids.toCatalogueShortId(id, "NewsReport")]);
    expect(catalogueParentLink(newsAlt)).toEqual(["/news", "Show"]);

    const tvAlt = {
      ...item,
      id: `${id}:youtube-alternate:1`,
      contentKind: YOUTUBE_ALTERNATE_CONTENT_KIND,
      ownerContentKind: "TvShowEpisode",
      episodeTitle: "Clips",
      podcastName: "Show",
    };
    expect(cataloguePlayableLink(tvAlt)).toEqual(["/tv", "Show", guids.toCatalogueShortId(id, "TvShowEpisode")]);
    expect(catalogueParentLink(tvAlt)).toEqual(["/tv", "Show"]);

    const episodeAlt = {
      ...item,
      id: `${id}:youtube-alternate:0`,
      contentKind: YOUTUBE_ALTERNATE_CONTENT_KIND,
      ownerContentKind: "Episode",
      episodeTitle: "Mirror upload",
      podcastName: "Show",
    };
    expect(cataloguePlayableLink(episodeAlt)).toEqual(["/podcast", "Show", guids.toBase64(id)]);
    expect(catalogueParentLink(episodeAlt)).toEqual(["/podcast", "Show"]);
  });

  it("gives an Also-on-YouTube card no page when the owner title, id or kind is missing", () => {
    const untitled = {
      ...item,
      id: `${id}:youtube-alternate:0`,
      contentKind: YOUTUBE_ALTERNATE_CONTENT_KIND,
      ownerContentKind: "Film",
      episodeTitle: "Channel",
      podcastName: "",
    };
    const unparsed = { ...untitled, podcastName: "One Off", id: "not-an-alternate" };
    const noKind = { ...untitled, podcastName: "One Off", ownerContentKind: undefined };
    expect(cataloguePlayableLink(untitled)).toBeNull();
    expect(catalogueParentLink(untitled)).toBeNull();
    expect(cataloguePlayableLink(unparsed)).toBeNull();
    expect(catalogueParentLink(unparsed)).toBeNull();
    expect(cataloguePlayableLink(noKind)).toBeNull();
    expect(catalogueParentLink(noKind)).toBeNull();
  });

  it("keeps a podcast episode on /podcast/ with its unprefixed short id", () => {
    expect(cataloguePlayableLink(item)).toEqual(["/podcast", "Show", guids.toBase64(id)]);
    expect(catalogueParentLink(item)).toEqual(["/podcast", "Show"]);
    expect(movedKindRedirect(`/podcast/Show/${guids.toBase64(id)}`, { ...item, contentKind: "Episode" }, guids)).toBeNull();
  });

  it("sends an old /podcast/OldName/shortId to /podcast/NewName/shortId after a podcast→podcast move (RPP #1670)", () => {
    const shortId = guids.toBase64(id);
    const target = movedKindRedirect(
      `/podcast/Old%20Show/${shortId}`,
      { id, contentKind: "Episode", episodeTitle: "One Off", podcastName: "Show" },
      guids
    );
    expect(target).toBe(`/podcast/${encodeURIComponent("Show")}/${shortId}`);
    expect(movedKindRedirect(
      `/podcast/Old%20Show/${shortId}`,
      { id, episodeTitle: "One Off", podcastName: "Show" },
      guids
    )).toBe(`/podcast/${encodeURIComponent("Show")}/${shortId}`);
  });

  it("does not 301 Film/TV/News paths away when an Episode (or kind-omitted) name mismatches (path guard)", () => {
    const shortId = guids.toBase64(id);
    const episode = { id, contentKind: "Episode" as const, episodeTitle: "One Off", podcastName: "Other Show" };
    const kindOmitted = { id, episodeTitle: "One Off", podcastName: "Other Show" };
    for (const path of [
      `/film/Slug/${shortId}`,
      `/tv/Slug/${shortId}`,
      `/news/Desk/${shortId}`,
    ]) {
      expect(movedKindRedirect(path, episode, guids)).toBeNull();
      expect(movedKindRedirect(path, kindOmitted, guids)).toBeNull();
    }
  });

  it("sends an old podcast guid that is now a film to /film/", () => {
    const target = movedKindRedirect(
      `/podcast/Old%20Show/${id}`,
      { id, contentKind: "Film", episodeTitle: "One Off", podcastName: "" },
      guids
    );
    expect(target).toBe(`/film/${encodeURIComponent("One Off")}/${guids.toCatalogueShortId(id, "Film")}`);
  });

  it("maps TV and news parent kinds to slug hubs and rejects unexpected kinds", () => {
    expect(catalogueParentHubCommands(CatalogueParentKind.TvShow, "Show A")).toEqual(["/tv", "Show A"]);
    expect(catalogueParentHubCommands(CatalogueParentKind.NewsOrganisation, "Show A")).toEqual(["/news", "Show A"]);
    expect(catalogueParentHubCommands("Film" as CatalogueParentKind, "Show A")).toBeNull();
    expect(catalogueParentHubCommands(undefined, "Show A")).toBeNull();
    expect(catalogueParentHubCommands(CatalogueParentKind.TvShow, "")).toBeNull();
  });

  it("navigates a transferred TV close to /tv/slug and stays put for an unknown kind", () => {
    const snackBar = { open: vi.fn() };
    const router = { navigate: vi.fn() };

    expect(applyTransferredPodcastKindClose(
      { transferred: true, targetKind: CatalogueParentKind.TvShow },
      "Show A",
      snackBar,
      router
    )).toBe(true);
    expect(router.navigate).toHaveBeenCalledWith(["/tv", "Show A"]);

    router.navigate.mockClear();
    expect(applyTransferredPodcastKindClose(
      { transferred: true, targetKind: CatalogueParentKind.NewsOrganisation },
      "Show A",
      snackBar,
      router
    )).toBe(true);
    expect(router.navigate).toHaveBeenCalledWith(["/news", "Show A"]);

    router.navigate.mockClear();
    expect(applyTransferredPodcastKindClose(
      { transferred: true, targetKind: "Film" as CatalogueParentKind },
      "Show A",
      snackBar,
      router
    )).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(snackBar.open).toHaveBeenCalledWith(
      "Podcast transferred but destination is unknown",
      "Ok",
      { duration: 10000 }
    );

    expect(applyTransferredPodcastKindClose({ updated: true } as never, "Show A", snackBar, router)).toBe(false);
  });

  it("sends a transferred news or TV series off /podcast/ and leaves a podcast series", () => {
    expect(movedSeriesHubPath("/podcast/Show%20A", "Show A", "NewsReport")).toBe(`/news/${encodeURIComponent("Show A")}`);
    expect(movedSeriesHubPath("/podcast/Show%20A", "Show A", "TvShowEpisode")).toBe(`/tv/${encodeURIComponent("Show A")}`);
    expect(movedSeriesHubPath("/podcast/Show%20A", "Show A", "Episode")).toBeNull();
    expect(movedSeriesHubPath(`/news/${encodeURIComponent("Show A")}`, "Show A", "NewsReport")).toBeNull();
  });

  describe("short page ids", () => {
    it("uses the kind-prefixed short id for film, TV, and news pages and never the raw guid", () => {
      const film = filmPageCommands("One Off", id);
      const tv = tvShowEpisodePageCommands("Show", id);
      const news = newsReportPageCommands("Desk", id);
      expect(film).toEqual(["/film", "One Off", guids.toCatalogueShortId(id, "Film")]);
      expect(tv).toEqual(["/tv", "Show", guids.toCatalogueShortId(id, "TvShowEpisode")]);
      expect(news).toEqual(["/news", "Desk", guids.toCatalogueShortId(id, "NewsReport")]);
      for (const commands of [film, tv, news]) {
        expect(commands[2]).not.toMatch(/^[0-9a-f]{8}-/i);
        expect(commands[2]).not.toBe(id);
        expect(guids.parseCatalogueShortId(commands[2])?.id).toBe(id);
      }
      expect(guids.parseCatalogueShortId(film[2])?.contentKind).toBe("Film");
      expect(guids.parseCatalogueShortId(tv[2])?.contentKind).toBe("TvShowEpisode");
      expect(guids.parseCatalogueShortId(news[2])?.contentKind).toBe("NewsReport");
    });

    it("builds exactly the path the moved-kind redirect expects, so a card click has no 301 hop", () => {
      for (const kind of ["Film", "TvShowEpisode", "NewsReport"] as const) {
        const episode = { ...item, contentKind: kind, podcastName: "Law & Order: SVU" };
        const commands = cataloguePlayableLink(episode);
        if (!commands) {
          throw new Error(`expected a page for ${kind}`);
        }
        const path = `${commands[0]}/${encodeURIComponent(commands[1])}/${commands[2]}`;
        expect(movedKindRedirect(path, episode, guids)).toBeNull();
      }
    });

    it("leaves non-guid ids untouched", () => {
      expect(catalogueShortPageId("not-a-guid", "NewsReport")).toBe("not-a-guid");
      expect(catalogueShortPageId("", "Film")).toBe("");
    });

    it("isGuid accepts any-case 8-4-4-4-12 guids and rejects everything else", () => {
      expect(isGuid(id)).toBe(true);
      expect(isGuid(id.toUpperCase())).toBe(true);
      expect(isGuid("not-a-guid")).toBe(false);
      expect(isGuid(guids.toCatalogueShortId(id, "Film"))).toBe(false);
      expect(isGuid("")).toBe(false);
      expect(isGuid(undefined)).toBe(false);
      expect(isGuid(null)).toBe(false);
    });

    it("links podcast episodes (Episode or no kind) by the unprefixed 22-char short id", () => {
      const short = guids.toBase64(id);
      expect(short).toHaveLength(22);
      expect(cataloguePlayableLink({ ...item, contentKind: "Episode" })).toEqual(["/podcast", "Show", short]);
      expect(cataloguePlayableLink(item)).toEqual(["/podcast", "Show", short]);
      expect(podcastEpisodePageCommands("Show", id)).toEqual(["/podcast", "Show", short]);
      expect(guids.parseCatalogueShortId(short)).toEqual({ id, contentKind: null });
    });

    it("leaves non-guid podcast episode ids untouched", () => {
      expect(podcastEpisodeShortPageId("id-1")).toBe("id-1");
      expect(podcastEpisodeShortPageId("")).toBe("");
    });
  });

  describe("podcast episode GUID redirect", () => {
    it("moves a full GUID URL to the short id once", () => {
      const short = guids.toBase64(id);
      expect(podcastEpisodeShortIdRedirect(`/podcast/Show/${id}`, "Show", id)).toBe(`/podcast/Show/${short}`);
      expect(podcastEpisodeShortIdRedirect(`/podcast/Show/${short}`, "Show", short)).toBeNull();
    });

    it("encodes the podcast name and never loops when it has reserved characters", () => {
      const name = "Law & Order: Pod, $ @";
      const target = podcastEpisodeShortIdRedirect(`/podcast/Law%20&%20Order:%20Pod,%20$%20@/${id}`, name, id)!;
      expect(target).toBe(`/podcast/${encodeURIComponent(name)}/${guids.toBase64(id)}`);
      expect(podcastEpisodeShortIdRedirect(target, name, guids.toBase64(id))).toBeNull();
    });

    it("ignores search terms, short ids, and a missing podcast name", () => {
      expect(podcastEpisodeShortIdRedirect("/podcast/Show/cults", "Show", "cults")).toBeNull();
      expect(podcastEpisodeShortIdRedirect(`/podcast//${id}`, "", id)).toBeNull();
    });
  });

  describe("samePath", () => {
    it("treats router-style and encodeURIComponent-style slugs as the same path", () => {
      expect(samePath("/tv/Law%20&%20Order:%20SVU/abc", `/tv/${encodeURIComponent("Law & Order: SVU")}/abc`)).toBe(true);
      expect(samePath("/news/A%2CB/abc?x=1#top", "/news/A,B/abc")).toBe(true);
      expect(samePath("/news/Desk/abc", "/news/Desk/abd")).toBe(false);
    });

    it("does not loop a TV episode whose show name has reserved characters", () => {
      const episode = { ...item, contentKind: "TvShowEpisode", podcastName: "Law & Order" };
      const short = guids.toCatalogueShortId(id, "TvShowEpisode");
      expect(movedKindRedirect(`/tv/Law%20&%20Order/${short}`, episode, guids)).toBeNull();
      expect(movedKindRedirect(`/tv/Law%20&%20Order/${id}`, episode, guids))
        .toBe(`/tv/${encodeURIComponent("Law & Order")}/${short}`);
    });
  });

  describe("share urls", () => {
    const origin = "https://example.test";
    const shortner = "https://s.example.test";

    it("shares film, TV, and news as their own page with the prefixed short id", () => {
      expect(catalogueShareUrl({ ...item, contentKind: "NewsReport", podcastName: "A & B" }, origin, shortner))
        .toBe(`${origin}/news/A%20%26%20B/${guids.toCatalogueShortId(id, "NewsReport")}`);
      expect(catalogueShareUrl({ ...item, contentKind: "TvShowEpisode" }, origin, shortner))
        .toBe(`${origin}/tv/Show/${guids.toCatalogueShortId(id, "TvShowEpisode")}`);
      expect(catalogueShareUrl({ ...item, contentKind: "Film" }, origin, shortner))
        .toBe(`${origin}/film/One%20Off/${guids.toCatalogueShortId(id, "Film")}`);
    });

    it("shares a film trailer as the film page, not through the shortener", () => {
      const trailer = {
        ...item,
        id: `${id}:trailer:0`,
        contentKind: "FilmTrailer",
        episodeTitle: "Synthetic Teaser",
        podcastName: "One Off",
      };
      const url = catalogueShareUrl(trailer, origin, shortner);
      if (!url) {
        throw new Error("expected a film page share url");
      }
      expect(url).toBe(`${origin}/film/One%20Off/${guids.toCatalogueShortId(id, "Film")}`);
      expect(url).not.toContain(":trailer:");
      expect(url.startsWith(shortner)).toBe(false);
    });

    it("shares a TV show trailer as the show hub, not through the shortener (RPP #1412)", () => {
      const trailer = {
        ...item,
        id: `${id}:trailer:0`,
        contentKind: "TvShowTrailer",
        podcastName: "Synthetic Show",
      };
      const url = catalogueShareUrl(trailer, origin, shortner);
      expect(url).toBe(`${origin}/tv/Synthetic%20Show`);
      expect(catalogueShareUrl({ ...trailer, podcastName: "" }, origin, shortner)).toBeNull();
      expect(catalogueShareUrl({ ...trailer, id: "not-a-trailer" }, origin, shortner)).toBeNull();
    });

    it("shares nothing when a film trailer has no film title or film id", () => {
      const untitled = {
        ...item,
        id: `${id}:trailer:0`,
        contentKind: "FilmTrailer",
        podcastName: "",
      };
      expect(catalogueShareUrl(untitled, origin, shortner)).toBeNull();
      expect(catalogueShareUrl({ ...untitled, podcastName: "One Off", id: "not-a-trailer" }, origin, shortner)).toBeNull();
    });

    it("shares an Also-on-YouTube card as the owning item's page, not through the shortener", () => {
      const filmAlt = {
        ...item,
        id: `${id}:youtube-alternate:0`,
        contentKind: YOUTUBE_ALTERNATE_CONTENT_KIND,
        ownerContentKind: "Film",
        podcastName: "One Off",
      };
      const url = catalogueShareUrl(filmAlt, origin, shortner);
      expect(url).toBe(`${origin}/film/One%20Off/${guids.toCatalogueShortId(id, "Film")}`);
      expect(url).not.toContain(":youtube-alternate:");
      expect(url!.startsWith(shortner)).toBe(false);

      const episodeAlt = {
        ...item,
        id: `${id}:youtube-alternate:0`,
        contentKind: YOUTUBE_ALTERNATE_CONTENT_KIND,
        ownerContentKind: "Episode",
        podcastName: "Show",
      };
      const episodeUrl = catalogueShareUrl(episodeAlt, origin, shortner);
      expect(episodeUrl).toBe(`${origin}/podcast/Show/${guids.toBase64(id)}`);
      expect(episodeUrl!.startsWith(shortner)).toBe(false);
    });

    it("keeps podcast episodes on the 22-character shortener key", () => {
      const url = catalogueShareUrl({ ...item, contentKind: "Episode" }, origin, shortner);
      expect(url).toBe(`${shortner}/${guids.toBase64(id)}`);
      expect(guids.toBase64(id)).toHaveLength(22);
    });
  });
});

describe('cataloguePlayableCommands', () => {
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  const guids = new GuidService();

  it('routes news reports and TV episodes under their parent hub by short id', () => {
    expect(cataloguePlayableCommands('NewsReport', 'Desk', id)).toEqual(['/news', 'Desk', guids.toCatalogueShortId(id, 'NewsReport')]);
    expect(cataloguePlayableCommands('TvShowEpisode', 'Nightly', id)).toEqual(['/tv', 'Nightly', guids.toCatalogueShortId(id, 'TvShowEpisode')]);
  });

  it('routes a film under its own name with the Film-prefixed short id, never the GUID', () => {
    const commands = cataloguePlayableCommands('Film', 'One Off', id);
    expect(commands).toEqual(['/film', 'One Off', guids.toCatalogueShortId(id, 'Film')]);
    expect(commands![2]).toHaveLength(23);
    expect(guids.parseCatalogueShortId(commands![2])).toEqual({ id, contentKind: 'Film' });
    expect(commands).not.toContain(id);
  });

  it('is null without a parent name or id, and for podcast episodes', () => {
    expect(cataloguePlayableCommands('NewsReport', '', id)).toBeNull();
    expect(cataloguePlayableCommands('NewsReport', 'Desk', undefined)).toBeNull();
    expect(cataloguePlayableCommands('Film', '', id)).toBeNull();
    expect(cataloguePlayableCommands('Episode', 'Show', id)).toBeNull();
  });
});

describe('review page row links', () => {
  const guids = new GuidService();
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  it('links podcast episodes and rows without a contentKind to /podcast/{name}/{shortId}', () => {
    expect(reviewPlayableLink({ id, title: 'Part', podcastName: 'Show' })).toEqual(['/podcast', 'Show', guids.toBase64(id)]);
    expect(reviewPlayableLink({ id, title: 'Part', podcastName: 'Show', contentKind: 'Episode' })).toEqual(['/podcast', 'Show', guids.toBase64(id)]);
    expect(reviewParentLink({ podcastName: 'Show' })).toEqual(['/podcast', 'Show']);
  });

  it('uses the API path as-is when GET /episode/{id} returns one', () => {
    expect(reviewPlayableLink({ id, title: 'Bulletin', contentKind: 'NewsReport', path: '/news/NBC%20News/bqqq' }))
      .toBe('/news/NBC%20News/bqqq');
  });

  it('prefers parentName / slug from the API for the fallback and parent links', () => {
    expect(reviewPlayableLink({ id, title: 'Part', podcastName: 'x', parentName: 'Nightly', contentKind: 'TvShowEpisode' }))
      .toEqual(['/tv', 'Nightly', guids.toCatalogueShortId(id, 'TvShowEpisode')]);
    expect(reviewPlayableLink({ id, title: 'One Off (2020)', slug: 'One Off', contentKind: 'Film' }))
      .toEqual(['/film', 'One Off', guids.toCatalogueShortId(id, 'Film')]);
    expect(reviewParentLink({ podcastName: 'x', parentName: 'Desk', contentKind: 'NewsReport' })).toEqual(['/news', 'Desk']);
  });

  it('uses the kind hub and the short base-64 id for news, TV and film', () => {
    expect(reviewPlayableLink({ id, title: 'Bulletin', podcastName: 'Desk', contentKind: 'NewsReport' }))
      .toEqual(['/news', 'Desk', guids.toCatalogueShortId(id, 'NewsReport')]);
    expect(reviewPlayableLink({ id, title: 'Part', podcastName: 'Nightly', contentKind: 'TvShowEpisode' }))
      .toEqual(['/tv', 'Nightly', guids.toCatalogueShortId(id, 'TvShowEpisode')]);
    expect(reviewPlayableLink({ id, title: 'One Off', contentKind: 'Film' }))
      .toEqual(['/film', 'One Off', guids.toCatalogueShortId(id, 'Film')]);
    expect(reviewParentLink({ podcastName: 'Desk', contentKind: 'NewsReport' })).toEqual(['/news', 'Desk']);
    expect(reviewParentLink({ podcastName: 'Nightly', contentKind: 'TvShowEpisode' })).toEqual(['/tv', 'Nightly']);
    expect(reviewParentLink({ podcastName: 'x', contentKind: 'Film' })).toBeNull();
    expect(reviewParentLink({ contentKind: 'NewsReport' })).toBeNull();
  });
});

describe('news report under a NewsShow (RPP #1652, nested)', () => {
  const guids = new GuidService();
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const desk = {
    id,
    episodeTitle: 'Bulletin',
    episodeDescription: '',
    release: new Date(),
    duration: '1:00',
    contentKind: 'NewsReport',
    podcastName: 'Desk News',
  };
  const underShow = { ...desk, newsShowId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', newsShowName: 'Night Brief' };

  it('nests a report under its show: /news/{org}/{show}/{n-id}; a desk report stays /news/{org}/{n-id}', () => {
    expect(newsReportItemCommands(underShow)).toEqual(['/news', 'Desk News', 'Night Brief', guids.toCatalogueShortId(id, 'NewsReport')]);
    expect(newsReportItemCommands({ ...desk, newsShowName: '  Night Brief  ' })).toEqual(['/news', 'Desk News', 'Night Brief', guids.toCatalogueShortId(id, 'NewsReport')]);
    for (const newsShowName of [null, undefined, '   ']) {
      expect(newsReportItemCommands({ ...desk, newsShowName })).toEqual(['/news', 'Desk News', guids.toCatalogueShortId(id, 'NewsReport')]);
    }
  });

  it('links cards and alternates through the nested path, never the flat /news/{show}/{id}', () => {
    expect(cataloguePlayableLink(underShow)).toEqual(['/news', 'Desk News', 'Night Brief', guids.toCatalogueShortId(id, 'NewsReport')]);
    expect(cataloguePlayableLink(desk)).toEqual(['/news', 'Desk News', guids.toCatalogueShortId(id, 'NewsReport')]);
    expect(newsShowHubCommands('Desk News', 'Night Brief')).toEqual(['/news', 'Desk News', 'Night Brief']);
  });

  it('shares a report under a show on the nested show path, encoding each segment', () => {
    expect(catalogueShareUrl(underShow, 'https://cultpodcasts.com', 'https://s.cultpodcasts.com'))
      .toBe(`https://cultpodcasts.com/news/Desk%20News/Night%20Brief/${guids.toCatalogueShortId(id, 'NewsReport')}`);
    expect(catalogueShareUrl({ ...underShow, podcastName: 'A & B', newsShowName: 'C/D' }, 'https://cultpodcasts.com', 'https://s.cultpodcasts.com'))
      .toBe(`https://cultpodcasts.com/news/A%20%26%20B/C%2FD/${guids.toCatalogueShortId(id, 'NewsReport')}`);
    expect(catalogueShareUrl(desk, 'https://cultpodcasts.com', 'https://s.cultpodcasts.com'))
      .toBe(`https://cultpodcasts.com/news/Desk%20News/${guids.toCatalogueShortId(id, 'NewsReport')}`);
  });

  it('keeps the parent link on the organisation, which is what the card and page label say', () => {
    expect(catalogueParentLink(underShow)).toEqual(['/news', 'Desk News']);
  });

  it('does not move a report already on its nested path, and moves the desk path or a wrong show to the nested path', () => {
    const short = guids.toCatalogueShortId(id, 'NewsReport');
    expect(movedKindRedirect(`/news/Desk%20News/Night%20Brief/${short}`, underShow, guids)).toBeNull();
    expect(movedKindRedirect(`/news/Desk%20News/${short}`, underShow, guids))
      .toBe(`/news/Desk%20News/Night%20Brief/${short}`);
    expect(movedKindRedirect(`/news/Desk%20News/Other%20Show/${short}`, underShow, guids))
      .toBe(`/news/Desk%20News/Night%20Brief/${short}`);
    expect(movedKindRedirect(`/podcast/Desk%20News/${short}`, underShow, guids))
      .toBe(`/news/Desk%20News/Night%20Brief/${short}`);
  });
  it('does not move a desk report on its organisation path', () => {
    const short = guids.toCatalogueShortId(id, 'NewsReport');
    expect(movedKindRedirect(`/news/Desk%20News/${short}`, desk, guids)).toBeNull();
  });

  it('sends an old podcast guid that is a report under a show straight to the nested show path', () => {
    expect(movedKindRedirect(`/podcast/Old%20Show/${id}`, underShow, guids))
      .toBe(`/news/Desk%20News/Night%20Brief/${guids.toCatalogueShortId(id, 'NewsReport')}`);
  });
});