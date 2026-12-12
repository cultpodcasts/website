import { ComponentFixture } from "@angular/core/testing";
import { Component, input } from "@angular/core";
import { SeriesHubComponent } from "./series-hub/series-hub.component";
import { RESPONSE_INIT, Type, provideZonelessChangeDetection } from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import { BehaviorSubject } from "rxjs";
import { TestBed } from "@angular/core/testing";
import { Router, UrlTree, provideRouter } from "@angular/router";
import { HttpErrorResponse } from "@angular/common/http";
import { of, throwError } from "rxjs";
import { environment } from "../environments/environment";
import { routes } from "./app.routes";
import {
  catalogueParentLink,
  cataloguePlayableLink,
  catalogueShareUrl,
  movedKindRedirect,
  owningNewsOrganisation,
  samePath,
} from "./catalogue-links";
import { ownedTvShowHubFilter } from "./playable-search-hit";
import { TvShowEpisodeCardComponent } from "./tv-show-episode-card/tv-show-episode-card.component";
import { NewsHubListComponent } from "./news-hub/news-hub-list.component";
import { SeoService } from "./seo.service";
import { GuidService } from "./guid.service";
import { NewsHubComponent } from "./news-hub/news-hub.component";
import { NewsHubService } from "./news-hub.service";
import { NewsReportComponent } from "./news-report/news-report.component";
import { isTvShowEpisodeShortId } from "./news-routes";
import { ODataService } from "./odata.service";
import { redirectOwnedTvShowHub } from "./redirect-owned-tv-show-hub.guard";
import { SearchResult } from "./search-result.interface";
import { SearchEngine } from "./search-engine.enum";
import { TvShowEpisodeComponent } from "./tv-show-episode/tv-show-episode.component";

/**
 * RPP #1414: a TV show may belong to a news organisation. Hub `/news/{org}/{name}`, playables
 * `/news/{org}/{name}/{shortId}` (no literal kind segment; the short id carries the kind), the 301 from `/tv/...`, and
 * the D1 `newsOrganisationId` facet for the hub list. All of it is behind `environment.tvShowNewsOrganisation`.
 */
@Component({ selector: "app-series-hub", template: "" })
class SeriesHubStub {
  readonly seriesName = input<string>();
  readonly hub = input<string>();
  readonly organisation = input<string>();
  readonly newsShowId = input<string>();
  readonly ownerOrganisationId = input<string>();
}

describe("TV show owned by a news organisation (RPP #1414)", () => {
  const guids = new GuidService();
  const id = "00112233-4455-4677-8899-aabbccddeeff";
  const tvShortId = guids.toCatalogueShortId(id, "TvShowEpisode");
  const newsShortId = guids.toCatalogueShortId(id, "NewsReport");
  const organisationId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const original = environment.tvShowNewsOrganisation;

  function tvHit(overrides: Partial<SearchResult> = {}): SearchResult {
    return {
      id,
      podcastName: "Nightly",
      episodeTitle: "Part One",
      episodeDescription: "",
      release: new Date("2026-01-02T00:00:00Z"),
      duration: "00:30:00",
      contentKind: "TvShowEpisode",
      newsOrganisationId: organisationId,
      newsOrganisationName: "Desk News",
      ...overrides,
    };
  }

  afterEach(() => {
    environment.tvShowNewsOrganisation = original;
  });

  it("is off in every shipped environment, so merging before the Api serves the facet changes nothing", () => {
    expect(original).toBe(false);
  });

  describe("links and canonical paths", () => {
    const nested = `/news/Desk%20News/Nightly/${tvShortId}`;
    const old = `/tv/Nightly/${tvShortId}`;

    it("keeps every TV URL on /tv while the flag is off, even for a hit that carries an owner", () => {
      environment.tvShowNewsOrganisation = false;
      expect(owningNewsOrganisation(tvHit())).toBeNull();
      expect(cataloguePlayableLink(tvHit())).toEqual(["/tv", "Nightly", tvShortId]);
      expect(catalogueParentLink(tvHit())).toEqual(["/tv", "Nightly"]);
      expect(movedKindRedirect(old, tvHit(), guids)).toBeNull();
    });

    it("links an owned TV episode to /news/{org}/{name}/{short id} and its parent to the nested hub", () => {
      environment.tvShowNewsOrganisation = true;
      expect(owningNewsOrganisation(tvHit())).toBe("Desk News");
      expect(cataloguePlayableLink(tvHit())).toEqual(["/news", "Desk News", "Nightly", tvShortId]);
      expect(catalogueParentLink(tvHit())).toEqual(["/news", "Desk News", "Nightly"]);
      expect(catalogueShareUrl(tvHit(), "https://cultpodcasts.com", "https://s.cultpodcasts.com"))
        .toBe(`https://cultpodcasts.com${nested}`);
    });

    it("leaves a TV show with no owner, and every other kind, on its own routes", () => {
      environment.tvShowNewsOrganisation = true;
      expect(cataloguePlayableLink(tvHit({ newsOrganisationId: null, newsOrganisationName: null }))).toEqual(["/tv", "Nightly", tvShortId]);
      expect(catalogueParentLink(tvHit({ newsOrganisationName: "  " }))).toEqual(["/tv", "Nightly"]);
      const report = tvHit({ contentKind: "NewsReport", podcastName: "Desk News" });
      expect(owningNewsOrganisation(report)).toBeNull();
      expect(cataloguePlayableLink(report)).toEqual(["/news", "Desk News", newsShortId]);
    });

    it("sends an owned TV episode seen at /tv or /podcast once to the nested path, and leaves the nested path alone", () => {
      environment.tvShowNewsOrganisation = true;
      expect(movedKindRedirect(old, tvHit(), guids)).toBe(nested);
      expect(movedKindRedirect(`/podcast/Nightly/${guids.toBase64(id)}`, tvHit(), guids)).toBe(nested);
      expect(movedKindRedirect(nested, tvHit(), guids)).toBeNull();
      expect(movedKindRedirect(nested.replace("%20", " "), tvHit(), guids)).toBeNull();
    });

    it("sends a show with no owner from the nested path back to /tv through the existing moved-kind rule", () => {
      environment.tvShowNewsOrganisation = true;
      const unowned = tvHit({ newsOrganisationId: null, newsOrganisationName: null });
      expect(movedKindRedirect(nested, unowned, guids)).toBe(old);
    });
  });

  describe("routes", () => {
    async function match(url: string): Promise<{ component: Type<unknown> | string | null; params: Record<string, string> } | null> {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter(routes)] });
      const router = TestBed.inject(Router);
      try {
        if (!await router.navigateByUrl(url)) {
          return null;
        }
      } catch {
        return null;
      }
      const leaf = router.routerState.snapshot.root.firstChild;
      return leaf ? { component: leaf.component, params: { ...leaf.params } } : null;
    }

    it("reads a t-prefixed short id, and only that, as a TV episode id", () => {
      expect(isTvShowEpisodeShortId(tvShortId)).toBe(true);
      expect(isTvShowEpisodeShortId(newsShortId)).toBe(false);
      expect(isTvShowEpisodeShortId("Nightly")).toBe(false);
      expect(isTvShowEpisodeShortId(guids.toBase64(id))).toBe(false);
    });

    it("/news/{org}/{name}/{t id} is the TV episode page, the TV show being `slug`", async () => {
      environment.tvShowNewsOrganisation = true;
      const found = await match(`/news/Desk%20News/Nightly/${tvShortId}`);
      expect(found?.component).toBe(TvShowEpisodeComponent);
      expect(found?.params).toEqual({ organisation: "Desk News", slug: "Nightly", query: tvShortId });
    });

    it("flag off: /news/{org}/{x}/{t id} is still the report route, exactly as before", async () => {
      environment.tvShowNewsOrganisation = false;
      const found = await match(`/news/Desk%20News/Nightly/${tvShortId}`);
      expect(found?.component).toBe(NewsReportComponent);
      expect(found?.params).toEqual({ slug: "Desk News", show: "Nightly", query: tvShortId });
    });

    it.each([true, false])("/news/{org}/{show}/{n id} stays a report under a NewsShow, and /news/{org}/{name} the hub (flag %s)", async (flag) => {
      environment.tvShowNewsOrganisation = flag;
      const report = await match(`/news/Desk%20News/Night%20Brief/${newsShortId}`);
      expect(report?.component).toBe(NewsReportComponent);
      expect(report?.params).toEqual({ slug: "Desk News", show: "Night Brief", query: newsShortId });
      const hub = await match("/news/Desk%20News/Nightly");
      expect(hub?.component).toBe(NewsHubComponent);
      expect(hub?.params).toEqual({ slug: "Desk News", show: "Nightly" });
    });

    it("/news/{org}/{t id} is still a desk report id (the 3-segment rule is unchanged)", async () => {
      environment.tvShowNewsOrganisation = true;
      const found = await match(`/news/Desk%20News/${tvShortId}`);
      expect(found?.component).toBe(NewsReportComponent);
    });
  });

  describe("hub resolution", () => {
    let getEntities: ReturnType<typeof vi.fn>;

    function respond(...entities: SearchResult[]) {
      return of({ status: 200, metadata: new Map<string, number>(), entities, searchEngine: SearchEngine.Azure });
    }

    function service(answerFor: (filter: string) => ReturnType<typeof respond>): NewsHubService {
      getEntities = vi.fn((_url: string, request: { filter: string }) => answerFor(request.filter));
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [{ provide: ODataService, useValue: { getEntities } }] });
      return TestBed.inject(NewsHubService);
    }

    const tvFilter = "(contentKind eq 'TvShowEpisode') and (seriesName eq 'Nightly')";
    const onlyTv = (hit?: SearchResult) => (filter: string) => filter === tvFilter && hit ? respond(hit) : respond();

    it("is the TV show the organisation owns, with the organisation id for the facet filter", async () => {
      environment.tvShowNewsOrganisation = true;
      await expect(service(onlyTv(tvHit())).resolve("Desk News", "Nightly"))
        .resolves.toEqual({ kind: "tv-show", showName: "Nightly", organisationId });
      expect(getEntities.mock.calls.at(-1)?.[1]).toMatchObject({ filter: tvFilter, top: 1 });
    });

    it("is not an organisation's show when another organisation owns it, or nobody does", async () => {
      environment.tvShowNewsOrganisation = true;
      await expect(service(onlyTv(tvHit({ newsOrganisationName: "Other News" }))).resolve("Desk News", "Nightly"))
        .resolves.toEqual({ kind: "unknown-show" });
      await expect(service(onlyTv(tvHit({ newsOrganisationId: null, newsOrganisationName: null }))).resolve("Desk News", "Nightly"))
        .resolves.toEqual({ kind: "unknown-show" });
      await expect(service(onlyTv()).resolve("Desk News", "Nightly")).resolves.toEqual({ kind: "unknown-show" });
    });

    it("matches the organisation exactly and case-sensitively, like every news hub", async () => {
      environment.tvShowNewsOrganisation = true;
      await expect(service(onlyTv(tvHit())).resolve("desk news", "Nightly")).resolves.toEqual({ kind: "unknown-show" });
    });

    it("asks nothing about TV shows while the flag is off", async () => {
      environment.tvShowNewsOrganisation = false;
      await expect(service(onlyTv(tvHit())).resolve("Desk News", "Nightly")).resolves.toEqual({ kind: "unknown-show" });
      expect(getEntities.mock.calls.every(([, request]) => !String(request.filter).includes("TvShowEpisode"))).toBe(true);
    });

    it("lets a NewsShow of that name win without asking about TV shows", async () => {
      environment.tvShowNewsOrganisation = true;
      const newsShow = tvHit({ contentKind: "NewsReport", podcastName: "Desk News", newsShowId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", newsShowName: "Nightly" });
      const hub = service((filter) => filter.includes("newsShowId") ? respond(newsShow) : respond(tvHit()));
      await expect(hub.resolve("Desk News", "Nightly")).resolves.toMatchObject({ kind: "show", showName: "Nightly" });
      expect(getEntities.mock.calls.every(([, request]) => !String(request.filter).includes("TvShowEpisode"))).toBe(true);
    });

    it("is unavailable, not unknown, when the TV lookup fails", async () => {
      environment.tvShowNewsOrganisation = true;
      const failing = service((filter) => filter === tvFilter
        ? throwError(() => new HttpErrorResponse({ status: 500 })) as never
        : respond());
      await expect(failing.resolve("Desk News", "Nightly")).resolves.toEqual({ kind: "unavailable" });
    });

    it("is still the organisation hub for /news/{org}", async () => {
      environment.tvShowNewsOrganisation = true;
      await expect(service(onlyTv(tvHit())).resolve("Desk News")).resolves.toEqual({ kind: "organisation" });
      expect(getEntities).not.toHaveBeenCalled();
    });
  });

  describe("/tv/{name} hub redirect", () => {
    async function run(hits: SearchResult[] | Error, options: { responseInit?: { status?: number; headers: Headers }; url?: string } = {}) {
      const calls: { filter?: string; top?: number }[] = [];
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        providers: [
          provideZonelessChangeDetection(),
          provideRouter([]),
          ...(options.responseInit ? [{ provide: RESPONSE_INIT, useValue: options.responseInit }] : []),
          {
            provide: ODataService,
            useValue: {
              getEntities: (_url: string, request: { filter?: string; top?: number }) => {
                calls.push(request);
                return hits instanceof Error ? throwError(() => hits) : of({ entities: hits });
              },
            },
          },
        ],
      }).compileComponents();
      const result = await TestBed.runInInjectionContext(() => redirectOwnedTvShowHub(
        { paramMap: { get: () => "Nightly" } } as never,
        { url: options.url ?? "/tv/Nightly" } as never
      ));
      return { result, calls };
    }

    it("asks nothing and stays on /tv while the flag is off", async () => {
      environment.tvShowNewsOrganisation = false;
      const { result, calls } = await run([tvHit()]);
      expect(result).toBe(true);
      expect(calls).toHaveLength(0);
    });

    it("301s a show an organisation owns to /news/{org}/{name}, keeping the query and fragment", async () => {
      environment.tvShowNewsOrganisation = true;
      const responseInit: { status?: number; headers: Headers } = { headers: new Headers() };
      const { result, calls } = await run([tvHit()], { responseInit, url: "/tv/Nightly?x=1#World" });
      expect(result).toBeInstanceOf(UrlTree);
      expect((result as UrlTree).toString()).toBe("/news/Desk%20News/Nightly?x=1#World");
      expect(responseInit.status).toBe(301);
      expect(responseInit.headers.get("Location")).toBe("/news/Desk%20News/Nightly?x=1#World");
      expect(calls[0]).toMatchObject({ filter: "(contentKind eq 'TvShowEpisode') and (seriesName eq 'Nightly')", top: 1 });
    });

    it("stays on /tv for a show with no owner, no hits, or a failed lookup", async () => {
      environment.tvShowNewsOrganisation = true;
      expect((await run([tvHit({ newsOrganisationId: null, newsOrganisationName: null })])).result).toBe(true);
      expect((await run([])).result).toBe(true);
      expect((await run(new HttpErrorResponse({ status: 500 }))).result).toBe(true);
    });
  });

  describe("components and filters", () => {
    it("the TV episode card links an owned show's episode and parent through the nested path, and /tv otherwise", async () => {
      async function card(hit: SearchResult) {
        TestBed.resetTestingModule();
        await TestBed.configureTestingModule({ imports: [TvShowEpisodeCardComponent], providers: [provideZonelessChangeDetection(), provideRouter([])] }).compileComponents();
        const fixture = TestBed.createComponent(TvShowEpisodeCardComponent);
        fixture.componentRef.setInput("episode", hit);
        fixture.detectChanges();
        const instance = fixture.componentInstance as unknown as { playable: string[]; parent: string[] };
        return { playable: instance.playable, parent: instance.parent };
      }
      environment.tvShowNewsOrganisation = true;
      expect(await card(tvHit())).toEqual({ playable: ["/news", "Desk News", "Nightly", tvShortId], parent: ["/news", "Desk News", "Nightly"] });
      expect(await card(tvHit({ newsOrganisationName: null }))).toEqual({ playable: ["/tv", "Nightly", tvShortId], parent: ["/tv", "Nightly"] });
      environment.tvShowNewsOrganisation = false;
      expect(await card(tvHit())).toEqual({ playable: ["/tv", "Nightly", tvShortId], parent: ["/tv", "Nightly"] });
    });

    it("the TV episode page's back-link is the nested hub under /news/{org}/{name}/{t id}, and /tv/{name} otherwise", async () => {
      async function backLink(params: Record<string, string>) {
        TestBed.resetTestingModule();
        await TestBed.configureTestingModule({
          imports: [TvShowEpisodeComponent],
          providers: [
            provideZonelessChangeDetection(),
            provideRouter([]),
            { provide: ActivatedRoute, useValue: { snapshot: { params }, params: new BehaviorSubject(params).asObservable() } },
            { provide: SeoService, useValue: { AddMetaTags: () => undefined } },
          ],
        }).compileComponents();
        const fixture: ComponentFixture<TvShowEpisodeComponent> = TestBed.createComponent(TvShowEpisodeComponent);
        return (fixture.componentInstance as unknown as { parentHub: () => string[] | null }).parentHub();
      }
      expect(await backLink({ organisation: "Desk News", slug: "Nightly", query: tvShortId })).toEqual(["/news", "Desk News", "Nightly"]);
      expect(await backLink({ slug: "Nightly", query: tvShortId })).toEqual(["/tv", "Nightly"]);
    });

    it("the news hub list renders the TV hub with the organisation id for a tv-show answer, and retitles the tab", async () => {
      const addMetaTags = vi.fn();
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [NewsHubListComponent],
        providers: [
          provideZonelessChangeDetection(),
          provideRouter([]),
          { provide: SeoService, useValue: { AddMetaTags: addMetaTags } },
          { provide: NewsHubService, useValue: { resolve: async () => ({ kind: "tv-show", showName: "Nightly", organisationId }) } },
        ],
      }).overrideComponent(NewsHubListComponent, { remove: { imports: [SeriesHubComponent] }, add: { imports: [SeriesHubStub] } }).compileComponents();
      const fixture = TestBed.createComponent(NewsHubListComponent);
      fixture.componentRef.setInput("slug", "Desk News");
      fixture.componentRef.setInput("show", "nightly");
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const hub = fixture.nativeElement.querySelector("app-series-hub");
      expect(hub).not.toBeNull();
      expect(hub.getAttribute("hub")).toBe("tv");
      expect(addMetaTags).toHaveBeenCalledWith({ title: "Nightly" });
    });

    it("doubles a quote in the show name and the organisation id in the owned hub filter", () => {
      expect(ownedTvShowHubFilter("Don't Panic", "a'b", false))
        .toBe("(contentKind eq 'TvShowEpisode') and (seriesName eq 'Don''t Panic') and (newsOrganisationId eq 'a''b')");
    });

    it("a show named like 'Law & Order' is already on its nested path, so it does not loop", () => {
      environment.tvShowNewsOrganisation = true;
      const hit = tvHit({ podcastName: "Law & Order", newsOrganisationName: "NBC News" });
      const target = movedKindRedirect("/tv/Law%20%26%20Order/x", hit, guids);
      expect(target).toBe(`/news/NBC%20News/Law%20%26%20Order/${tvShortId}`);
      expect(movedKindRedirect(target!, hit, guids)).toBeNull();
      expect(samePath(`/news/NBC News/Law & Order/${tvShortId}`, target!)).toBe(true);
    });
  });
});
