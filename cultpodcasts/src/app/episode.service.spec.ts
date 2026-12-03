import { HttpErrorResponse } from "@angular/common/http";
import { Observable, of, throwError } from "rxjs";
import { EpisodeService } from "./episode.service";
import { SearchResult } from "./search-result.interface";

function unknownField(name = "seriesName"): HttpErrorResponse {
  return new HttpErrorResponse({
    status: 400,
    statusText: "Bad Request",
    error: {
      error: {
        message: `Invalid expression: Could not find a property named '${name}' on type 'search.document'.`,
      },
    },
  });
}

function empty400(): HttpErrorResponse {
  return new HttpErrorResponse({ status: 400, statusText: "Bad Request", error: {} });
}

function hit(fields: Partial<SearchResult> & { title?: string; seriesName?: string }): SearchResult {
  return {
    id: "ep-1",
    podcastName: "",
    episodeTitle: "",
    episodeDescription: "",
    release: new Date(0),
    duration: "00:01:00",
    ...fields,
  };
}

function service(respond: (filter: string) => Observable<unknown>) {
  const filters: string[] = [];
  const episode = new EpisodeService({
    getEntities: (_url: string, request: { filter: string }) => {
      filters.push(request.filter);
      return respond(request.filter);
    },
  } as never, {} as never);
  return { filters, episode };
}

describe("EpisodeService", () => {
  it("returns the one seriesName hit and does not query podcastName", async () => {
    const { filters, episode } = service(() => of({
      status: 200,
      entities: [hit({ title: "Hello", seriesName: "Show" })],
    }));

    const found = await episode.GetEpisodeDetailsFromApi("ep-1", "Show");

    expect(found?.episodeTitle).toBe("Hello");
    expect(found?.podcastName).toBe("Show");
    expect(filters).toEqual(["(seriesName eq 'Show') and (id eq 'ep-1')"]);
  });

  it("returns undefined when seriesName is 200 and the hit count is not one, without querying podcastName", async () => {
    for (const entities of [[], [hit({}), hit({})]]) {
      const { filters, episode } = service(() => of({ status: 200, entities }));
      await expect(episode.GetEpisodeDetailsFromApi("ep-1", "Show")).resolves.toBeUndefined();
      expect(filters).toEqual(["(seriesName eq 'Show') and (id eq 'ep-1')"]);
    }
  });

  it("queries podcastName only when seriesName fails as an unknown field", async () => {
    const { filters, episode } = service((filter) => {
      if (filter.includes("seriesName")) {
        return throwError(() => unknownField());
      }
      return of({ status: 200, entities: [hit({ episodeTitle: "Live", podcastName: "Show" })] });
    });

    const found = await episode.GetEpisodeDetailsFromApi("ep-1", "Show");

    expect(found?.episodeTitle).toBe("Live");
    expect(filters[0]).toContain("seriesName");
    expect(filters[1]).toContain("podcastName");
    expect(filters).toHaveLength(2);
  });

  it("throws and does not query podcastName when seriesName fails for another reason", async () => {
    const server = new HttpErrorResponse({ status: 500, statusText: "Server Error", error: { message: "timeout" } });
    const { filters, episode } = service(() => throwError(() => server));

    await expect(episode.GetEpisodeDetailsFromApi("ep-1", "Show")).rejects.toBe(server);
    expect(filters).toHaveLength(1);
    expect(filters[0]).toContain("seriesName");
  });

  it("does not query podcastName when Azure names a non-series missing field", async () => {
    const { filters, episode } = service(() => throwError(() => unknownField("contentKind")));

    await expect(episode.GetEpisodeDetailsFromApi("ep-1", "Show")).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(filters).toEqual(["(seriesName eq 'Show') and (id eq 'ep-1')"]);
  });

  it("adds contentKind to a TV episode lookup", async () => {
    const { filters, episode } = service(() => of({
      status: 200,
      entities: [hit({ title: "Part", seriesName: "Nightly" })],
    }));

    await episode.GetEpisodeDetailsFromApi("ep-1", "Nightly", "TvShowEpisode");

    expect(filters).toEqual([
      "(contentKind eq 'TvShowEpisode') and (seriesName eq 'Nightly') and (id eq 'ep-1')",
    ]);
  });

  it("looks up by unique id without a contentKind clause", async () => {
    const { filters, episode } = service(() => of({
      status: 200,
      entities: [hit({ title: "Part", seriesName: "Nightly" })],
    }));

    await episode.getPlayableById("ep-1");

    expect(filters).toEqual(["(id eq 'ep-1')"]);
  });

  it("retries once without contentKind when Azure names that field unknown", async () => {
    const { filters, episode } = service((filter) => {
      if (filter.includes("contentKind")) {
        return throwError(() => unknownField("contentKind"));
      }
      return of({ status: 200, entities: [hit({ title: "Part", seriesName: "Nightly" })] });
    });

    const found = await episode.GetEpisodeDetailsFromApi("ep-1", "Nightly", "TvShowEpisode");

    expect(found?.episodeTitle).toBe("Part");
    expect(filters).toEqual([
      "(contentKind eq 'TvShowEpisode') and (seriesName eq 'Nightly') and (id eq 'ep-1')",
      "(seriesName eq 'Nightly') and (id eq 'ep-1')",
    ]);
  });

  it("does not retry without contentKind on an opaque empty 400", async () => {
    const { filters, episode } = service((filter) => {
      if (filter.includes("contentKind")) {
        return throwError(() => empty400());
      }
      return of({ status: 200, entities: [hit({ title: "One Off" })] });
    });

    await expect(episode.GetEpisodeDetailsFromApi("ep-1", "One Off", "Film")).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(filters).toEqual([
      "(contentKind eq 'Film') and (seriesName eq 'One Off') and (id eq 'ep-1')",
    ]);
  });
});

describe("EpisodeService hub page details", () => {
  function recorder() {
    const urls: string[] = [];
    const episode = new EpisodeService({} as never, {
      get: (url: string) => {
        urls.push(url);
        return of({ title: "x" });
      },
    } as never);
    return { urls, episode };
  }

  it("asks the nested /pagedetails/news/{outlet}/{show} for a show hub, encoding each name the same way", async () => {
    const { urls, episode } = recorder();
    await episode.getHubPageDetailsViaApi("news", "BBC News", "Night Brief");
    await episode.getHubPageDetailsViaApi("news", "O'Desk", "O'Hara Live");
    expect(urls.map((url) => new URL(url).pathname)).toEqual([
      "/pagedetails/news/BBC%20News/Night%20Brief",
      "/pagedetails/news/O%2527Desk/O%2527Hara%20Live",
    ]);
  });

  it("asks /pagedetails/news/{outlet}/{show}/{id} for a report under a show, and /pagedetails/{outlet}/{id} for a desk report", async () => {
    const { urls, episode } = recorder();
    await episode.getEpisodeDetailsFromKvViaApi("ep-1", "BBC News", "Night Brief");
    await episode.getEpisodeDetailsFromKvViaApi("ep-2", "BBC News");
    expect(urls.map((url) => new URL(url).pathname)).toEqual([
      "/pagedetails/news/BBC%20News/Night%20Brief/ep-1",
      "/pagedetails/BBC%20News/ep-2",
    ]);
  });

  it("asks /pagedetails/news/{name} for an organisation hub", async () => {
    const urls: string[] = [];
    const episode = new EpisodeService({} as never, {
      get: (url: string) => {
        urls.push(url);
        return of({ title: "Night Brief" });
      },
    } as never);
    await expect(episode.getHubPageDetailsViaApi("news", "Night Brief")).resolves.toEqual({ title: "Night Brief" });
    await episode.getHubPageDetailsViaApi("news", "O'Hara Live");
    expect(urls.map((url) => new URL(url).pathname)).toEqual([
      "/pagedetails/news/Night%20Brief",
      "/pagedetails/news/O%2527Hara%20Live",
    ]);
  });
});