import { TestBed } from "@angular/core/testing";
import { HttpErrorResponse } from "@angular/common/http";
import { of, throwError } from "rxjs";
import { NewsHubService, organisationShowsSampleSize } from "./news-hub.service";
import { ODataService } from "./odata.service";
import { SearchResult } from "./search-result.interface";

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

  function respond(...entities: SearchResult[]) {
    return of({ status: 200, metadata: new Map<string, number>(), entities });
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

    it("is a show when the full-text probe finds a show named the slug, with its id for the hub filter", async () => {
      getEntities.mockReturnValue(respond(textHit));
      await expect(service().resolve("Night Brief")).resolves.toEqual({ kind: "show", showId, showName: "Night Brief" });
      expect(getEntities).toHaveBeenCalledTimes(1);
      const request = getEntities.mock.calls[0][1];
      expect(request.search).toBe("Night Brief");
      expect(request.searchFields).toBe("newsShowName");
      expect(request.filter).toBe("(contentKind eq 'NewsReport') and (newsShowId ne null)");
    });

    it("finds the show from a lower-case or separated slug and uses the show's own name", async () => {
      for (const slug of ["night brief", "night-brief", "night_brief", "NIGHT-BRIEF"]) {
        getEntities.mockReturnValue(respond(textHit));
        await expect(service().resolve(slug)).resolves.toEqual({ kind: "show", showId, showName: "Night Brief" });
        expect(getEntities.mock.calls.at(-1)?.[1].search).toBe(slug.replace(/[-_]+/g, " "));
        TestBed.resetTestingModule();
      }
    });

    it("ignores hits for other shows and picks the one named the slug", async () => {
      const other = report({ newsShowId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", newsShowName: "Night Brief Extra" });
      getEntities.mockReturnValue(respond(other, textHit, other));
      await expect(service().resolve("night brief")).resolves.toMatchObject({ kind: "show", showId });
    });

    it("does not guess between two different shows with the same key, and falls to the exact name", async () => {
      const twin = report({ newsShowId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", newsShowName: "Night-Brief" });
      getEntities
        .mockReturnValueOnce(respond(textHit, twin))
        .mockReturnValue(respond(textHit));
      await expect(service().resolve("Night Brief")).resolves.toMatchObject({ kind: "show", showId });
      expect(getEntities.mock.calls[1][1].filter).toBe("(contentKind eq 'NewsReport') and (newsShowName eq 'Night Brief')");
      expect(getEntities.mock.calls[1][1].top).toBe(1);
    });

    it("uses the exact name filter when the full-text probe finds nothing (D1 holds the name filterable)", async () => {
      getEntities.mockReturnValueOnce(respond()).mockReturnValue(respond(textHit));
      await expect(service().resolve("Night Brief")).resolves.toEqual({ kind: "show", showId, showName: "Night Brief" });
      expect(getEntities).toHaveBeenCalledTimes(2);
    });

    it("is an organisation when neither lookup finds a show, and does not repeat a refused exact filter", async () => {
      getEntities.mockImplementation((_url: string, request: { searchFields?: string }) =>
        request.searchFields
          ? respond()
          : throwError(() => new HttpErrorResponse({ status: 400, error: { error: { message: "The field 'newsShowName' is not filterable." } } })));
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

    it("keeps quotes in the slug out of the OData filter", async () => {
      getEntities.mockReturnValue(respond());
      await service().resolve("O'Hara Live");
      expect(getEntities.mock.calls[1][1].filter).toBe(
        "(contentKind eq 'NewsReport') and (newsShowName eq 'O''Hara Live')"
      );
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

    it("does not search for an empty slug", async () => {
      await expect(service().resolve("")).resolves.toEqual({ kind: "organisation" });
      expect(getEntities).not.toHaveBeenCalled();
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
