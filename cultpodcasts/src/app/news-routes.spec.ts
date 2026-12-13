import { Type, provideZonelessChangeDetection } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { routes } from "./app.routes";
import { GuidService } from "./guid.service";
import { NewsHubComponent } from "./news-hub/news-hub.component";
import { NewsReportComponent } from "./news-report/news-report.component";
import { isNewsItemId } from "./news-routes";

/** RPP #1652: nested news routes and the one rule that tells the 2-segment shapes apart. */
describe("nested news routes", () => {
  const guids = new GuidService();
  const id = "00112233-4455-4677-8899-aabbccddeeff";
  const shortId = guids.toCatalogueShortId(id, "NewsReport");

  async function match(url: string): Promise<{ component: Type<unknown> | string | null; params: Record<string, string> } | null> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter(routes)] });
    const router = TestBed.inject(Router);
    try {
      if (!await router.navigateByUrl(url)) {
        return null;
      }
    } catch {
      // NG04002: no route matches.
      return null;
    }
    const leaf = router.routerState.snapshot.root.firstChild;
    return leaf ? { component: leaf.component, params: { ...leaf.params } } : null;
  }

  describe("isNewsItemId", () => {
    it("is true for a full GUID, an unprefixed short id and a news-prefixed short id", () => {
      expect(isNewsItemId(id)).toBe(true);
      expect(isNewsItemId(guids.toBase64(id))).toBe(true);
      expect(isNewsItemId(shortId)).toBe(true);
    });

    it("is false for names, slugs and blanks", () => {
      for (const name of ["Panorama", "night brief", "night_brief", "A Current Affair", "20-20", "48 Hours", "id_bbbbbbbbbbbb", ""]) {
        expect(isNewsItemId(name)).toBe(false);
      }
    });
  });

  it("serves /news/{outlet} as the organisation hub", async () => {
    const route = await match("/news/BBC%20News");
    expect(route?.component).toBe(NewsHubComponent);
    expect(route?.params).toEqual({ slug: "BBC News" });
  });

  it("serves /news/{outlet}/{show} as the show hub: the outlet is slug, the show is show", async () => {
    const route = await match("/news/BBC%20News/Panorama");
    expect(route?.component).toBe(NewsHubComponent);
    expect(route?.params).toEqual({ slug: "BBC News", show: "Panorama" });
  });

  it("serves a show named like a word, a number or a slug as a show hub, not an item", async () => {
    for (const show of ["20-20", "48%20Hours", "A%20Current%20Affair", "night_brief"]) {
      const route = await match(`/news/ABC%20News/${show}`);
      expect(route?.component).toBe(NewsHubComponent);
      expect(route?.params["show"]).toBe(decodeURIComponent(show));
    }
  });

  it("serves /news/{outlet}/{id} as a desk report when the second segment is an item id (short id, prefixed short id or GUID)", async () => {
    for (const second of [shortId, guids.toBase64(id), id]) {
      const route = await match(`/news/BBC%20News/${second}`);
      expect(route?.component).toBe(NewsReportComponent);
      expect(route?.params).toEqual({ slug: "BBC News", query: second });
    }
  });

  it("serves /news/{outlet}/{show}/{id} as a report under the show", async () => {
    const route = await match(`/news/BBC%20News/Panorama/${shortId}`);
    expect(route?.component).toBe(NewsReportComponent);
    expect(route?.params).toEqual({ slug: "BBC News", show: "Panorama", query: shortId });
  });

  it("does not route a deeper news path", async () => {
    expect(await match(`/news/BBC%20News/Panorama/${shortId}/extra`)).toBeNull();
  });

  it("serves a flat /news/{show} as an organisation hub lookup (the show name is no longer a show)", async () => {
    const route = await match("/news/Panorama");
    expect(route?.component).toBe(NewsHubComponent);
    expect(route?.params).toEqual({ slug: "Panorama" });
  });
});
