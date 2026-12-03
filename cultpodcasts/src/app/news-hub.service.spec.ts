import { TestBed } from "@angular/core/testing";
import { HttpErrorResponse } from "@angular/common/http";
import { of, throwError } from "rxjs";
import { NewsHubService, organisationShowsSampleSize } from "./news-hub.service";
import { ODataService } from "./odata.service";
import { SearchResult } from "./search-result.interface";
import { SearchEngine } from "./search-engine.enum";

describe("NewsHubService", () => {
  const showId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  let getEntities: ReturnType<typeof vi.fn>;

  function report(overrides: Partial<SearchResult> = {}): SearchResult {
    return {
      id: "report-1",
      podcastName: "Desk News",
      episodeTitle: "Bulletin",
      episodeDescription: "",
      release: new Date("2026-01-02T00:00:00Z"),
      duration: "00:05:00",
      contentKind: "NewsReport",
      ...overrides,
    };
  }

  function respondOn(searchEngine: SearchEngine, ...entities: SearchResult[]) {
    return of({ status: 200, metadata: new Map<string, number>(), entities, searchEngine });
  }

  function respond(...entities: SearchResult[]) {
    return respondOn(SearchEngine.Azure, ...entities);
  }

  function service(): NewsHubService {
    TestBed.configureTestingModule({ providers: [{ provide: ODataService, useValue: { getEntities } }] });
    return TestBed.inject(NewsHubService);
  }

  beforeEach(() => {
    getEntities = vi.fn();
  });

  describe("resolve", () => {
    const textHit = report({ newsShowId: showId, newsShowName: "Night Brief" });
    const otherId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const badRequest = () => throwError(() => new HttpErrorResponse({
      status: 400,
      error: { error: { message: "The field 'newsShowName' is not filterable." } },
    }));

    it("is a show when the full-text probe finds a show named the slug, with its id for the hub filter", async () => {
      getEntities.mockReturnValue(respond(textHit));
      await expect(service().resolve("Night Brief")).resolves.toEqual({ kind: "show", showId, showName: "Night Brief" });
      expect(getEntities).toHaveBeenCalledTimes(1);
      const request = getEntities.mock.calls[0][1];
      expect(request.search).toBe("Night Brief");
      expect(request.searchFields).toBe("newsShowName");
      expect(request.filter).toBe("(contentKind eq 'NewsReport') and (newsShowId ne null)");
    });

    it("probes in relevance order over 100 reports, so a quiet show is not pushed out by prolific ones", async () => {
      getEntities.mockReturnValue(respond(textHit));
      await service().resolve("Night Brief");
      const request = getEntities.mock.calls[0][1];
      expect(request.orderby).toBe("");
      expect(request.top).toBe(100);
    });

    it("finds the show from a lower-case or separated slug and uses the show's own name", async () => {
      for (const slug of ["night brief", "night-brief", "night_brief", "NIGHT-BRIEF"]) {
        getEntities.mockReturnValue(respond(textHit));
        await expect(service().resolve(slug)).resolves.toEqual({ kind: "show", showId, showName: "Night Brief" });
        expect(getEntities.mock.calls.at(-1)?.[1].search).toBe(slug.replace(/[-_]+/g, " "));
        TestBed.resetTestingModule();
      }
    });

    it("finds a show whose name has punctuation from its RPP slug form", async () => {
      const tonights = report({ newsShowId: showId, newsShowName: "Today's Brief" });
      for (const slug of ["todays_brief", "todays-brief", "Todays Brief", "Today's Brief"]) {
        getEntities.mockReturnValue(respond(tonights));
        await expect(service().resolve(slug)).resolves.toEqual({ kind: "show", showId, showName: "Today's Brief" });
        TestBed.resetTestingModule();
      }
    });

    it("finds a show with a non-Latin name by name, and by its id_ slug", async () => {
      const hit = report({ newsShowId: showId, newsShowName: "新聞" });
      getEntities.mockReturnValue(respond(hit));
      await expect(service().resolve("新聞")).resolves.toEqual({ kind: "show", showId, showName: "新聞" });
      TestBed.resetTestingModule();
      getEntities.mockReturnValue(respond(hit));
      await expect(service().resolve("id_bbbbbbbbbbbb")).resolves.toEqual({ kind: "show", showId, showName: "新聞" });
    });

    it("ignores hits for other shows and picks the one named the slug", async () => {
      const other = report({ newsShowId: otherId, newsShowName: "Night Brief Extra" });
      getEntities.mockReturnValue(respond(other, textHit, other));
      await expect(service().resolve("night brief")).resolves.toMatchObject({ kind: "show", showId });
    });

    it("lets the exact show name win over a different show whose slug collides, without a second request", async () => {
      const twin = report({ newsShowId: otherId, newsShowName: "Night-Brief" });
      getEntities.mockReturnValue(respond(twin, textHit));
      await expect(service().resolve("Night Brief")).resolves.toMatchObject({ kind: "show", showId });
      expect(getEntities).toHaveBeenCalledTimes(1);
    });

    it("does not guess between two shows that share a slug when no name is exact", async () => {
      const bang = report({ newsShowId: otherId, newsShowName: "Night Brief!" });
      getEntities.mockReturnValue(respond(textHit, bang));
      await expect(service().resolve("night_brief")).resolves.toEqual({ kind: "organisation" });
    });

    it("sends only sanitised words, keeping an in-word apostrophe, and skips the probe when none remain", async () => {
      getEntities.mockReturnValue(respond());
      await service().resolve("Don't \"Stop\" (now)* +x|y?");
      expect(getEntities.mock.calls[0][1].search).toBe("Don't Stop now x y");
      getEntities.mockClear();
      TestBed.resetTestingModule();
      for (const slug of ["---", "_ _", "\"*()", "'", ""]) {
        await expect(service().resolve(slug)).resolves.toEqual({ kind: "organisation" });
        TestBed.resetTestingModule();
      }
      expect(getEntities).not.toHaveBeenCalled();
    });

    it("never sends the exact name filter when Azure answered the probe (it would be a guaranteed 400)", async () => {
      getEntities.mockReturnValue(respond());
      await expect(service().resolve("Desk News")).resolves.toEqual({ kind: "organisation" });
      expect(getEntities).toHaveBeenCalledTimes(1);
    });

    it("uses the exact name filter when D1 answered the probe and found nothing", async () => {
      getEntities.mockReturnValueOnce(respondOn(SearchEngine.D1)).mockReturnValue(respondOn(SearchEngine.D1, textHit));
      await expect(service().resolve("Night Brief")).resolves.toEqual({ kind: "show", showId, showName: "Night Brief" });
      expect(getEntities).toHaveBeenCalledTimes(2);
      const exact = getEntities.mock.calls[1][1];
      expect(exact.filter).toBe("(contentKind eq 'NewsReport') and (newsShowName eq 'Night Brief')");
      expect(exact.top).toBe(1);
    });

    it("keeps quotes in the slug out of the OData filter", async () => {
      getEntities.mockReturnValue(respondOn(SearchEngine.D1));
      await service().resolve("O'Hara Live");
      expect(getEntities.mock.calls[1][1].filter).toBe(
        "(contentKind eq 'NewsReport') and (newsShowName eq 'O''Hara Live')"
      );
    });

    it("tries the exact name filter when the probe failed (engine unknown), and a 503 never disables it", async () => {
      getEntities.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 503 })));
      const hub = service();
      await expect(hub.resolve("Night Brief")).resolves.toEqual({ kind: "organisation" });
      expect(getEntities).toHaveBeenCalledTimes(2);
      getEntities.mockClear();
      getEntities.mockReturnValueOnce(respondOn(SearchEngine.D1)).mockReturnValue(respondOn(SearchEngine.D1, textHit));
      await expect(hub.resolve("Night Brief")).resolves.toMatchObject({ kind: "show", showId });
      expect(getEntities).toHaveBeenCalledTimes(2);
    });

    it("stops sending the exact name filter after a 400 refused it", async () => {
      getEntities.mockImplementation((_url: string, request: { searchFields?: string }) =>
        request.searchFields ? respondOn(SearchEngine.D1) : badRequest());
      const hub = service();
      await expect(hub.resolve("Desk News")).resolves.toEqual({ kind: "organisation" });
      expect(getEntities).toHaveBeenCalledTimes(2);
      await expect(hub.resolve("Desk News")).resolves.toEqual({ kind: "organisation" });
      expect(getEntities).toHaveBeenCalledTimes(3);
    });

    it("is an organisation for a hit that carries no show id", async () => {
      getEntities.mockReturnValue(respond(report({ newsShowName: "Night Brief" })));
      await expect(service().resolve("Night Brief")).resolves.toEqual({ kind: "organisation" });
    });

    it("falls back to the organisation hub when search has no show fields or fails", async () => {
      getEntities.mockReturnValue(throwError(() => new HttpErrorResponse({
        status: 400,
        error: { error: { message: "Could not find a property named 'newsShowName' on type 'search.document'." } },
      })));
      const hub = service();
      await expect(hub.resolve("Night Brief")).resolves.toEqual({ kind: "organisation" });
      getEntities.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 503 })));
      await expect(hub.resolve("Night Brief")).resolves.toEqual({ kind: "organisation" });
    });
  });
  describe("organisationShows", () => {
    it("lists each show once, newest report first, from the organisation's show reports", async () => {
      const other = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
      getEntities.mockReturnValue(respond(
        report({ id: "1", newsShowId: showId, newsShowName: "Night Brief" }),
        report({ id: "2", newsShowId: other, newsShowName: "Late Brief" }),
        report({ id: "3", newsShowId: showId, newsShowName: "Night Brief" }),
        report({ id: "4", newsShowId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", newsShowName: "  " }),
        report({ id: "5" })
      ));
      await expect(service().organisationShows("Desk News")).resolves.toEqual([
        { id: showId, name: "Night Brief" },
        { id: other, name: "Late Brief" },
      ]);
      const request = getEntities.mock.calls[0][1];
      expect(request.filter).toBe(
        "(contentKind eq 'NewsReport') and (seriesName eq 'Desk News') and (newsShowId ne null)"
      );
      expect(request.orderby).toBe("release desc");
      expect(request.top).toBe(organisationShowsSampleSize);
    });

    it("retries on podcastName once when seriesName is unknown", async () => {
      getEntities
        .mockReturnValueOnce(throwError(() => new HttpErrorResponse({
          status: 400,
          error: { error: { message: "Could not find a property named 'seriesName' on type 'search.document'." } },
        })))
        .mockReturnValue(respond(report({ newsShowId: showId, newsShowName: "Night Brief" })));
      await expect(service().organisationShows("Desk News")).resolves.toEqual([{ id: showId, name: "Night Brief" }]);
      expect(getEntities.mock.calls[1][1].filter).toBe(
        "(contentKind eq 'NewsReport') and (podcastName eq 'Desk News') and (newsShowId ne null)"
      );
    });

    it("is empty when the show fields are unknown, on another failure, and for an empty name", async () => {
      getEntities.mockReturnValue(throwError(() => new HttpErrorResponse({
        status: 400,
        error: { error: { message: "Could not find a property named 'newsShowName' on type 'search.document'." } },
      })));
      const hub = service();
      await expect(hub.organisationShows("Desk News")).resolves.toEqual([]);
      expect(getEntities).toHaveBeenCalledTimes(1);
      getEntities.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
      await expect(hub.organisationShows("Desk News")).resolves.toEqual([]);
      getEntities.mockClear();
      await expect(hub.organisationShows("")).resolves.toEqual([]);
      expect(getEntities).not.toHaveBeenCalled();
    });
  });
});
