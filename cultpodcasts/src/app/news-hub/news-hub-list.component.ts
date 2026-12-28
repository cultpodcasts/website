import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import { SeriesHubComponent } from "../series-hub/series-hub.component";
import { SearchBusyNoticeComponent } from "../search-busy-notice/search-busy-notice.component";
import { SiteLoadingComponent } from "../site-loading/site-loading.component";
import { displayCatalogName } from "../display-catalog-name";
import { NewsHub, NewsHubService } from "../news-hub.service";
import { SeoService } from "../seo.service";

/**
 * Resolves `/news/{slug}` (the organisation) or `/news/{slug}/{show}` (one of its shows) and renders the hub list
 * for it. The list waits for the answer so it loads once, with the right filter: organisation `seriesName`, or
 * the show's `newsShowId`. A show the organisation does not have is an empty "not found" hub, never the
 * organisation's own list (RPP #1652). Runs in the deferred part of the page only, so server render stays the
 * loading placeholder (and its SEO).
 */
@Component({
  selector: "app-news-hub-list",
  imports: [SearchBusyNoticeComponent, SeriesHubComponent, SiteLoadingComponent, RouterLink],
  templateUrl: "./news-hub-list.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewsHubListComponent {
  /** The outlet (organisation) segment. */
  readonly slug = input.required<string>();
  /** The show segment of a nested show hub; empty for the organisation hub. */
  readonly show = input<string>("");
  protected readonly hub = signal<NewsHub | null>(null);
  protected readonly displayCatalogName = displayCatalogName;
  /** The show's own name for its heading (the URL may be a lower-case slug), else the organisation. */
  protected readonly name = computed(() => {
    const hub = this.hub();
    return hub?.kind === "show" ? hub.showName : this.slug();
  });
  protected readonly showId = computed(() => {
    const hub = this.hub();
    return hub?.kind === "show" ? hub.showId : undefined;
  });
  private readonly news = inject(NewsHubService);
  private readonly seo = inject(SeoService);
  private resolving = "";
  /** #904: bumped by "Try again" after a busy answer. */
  private readonly attempt = signal(0);

  protected tryAgain(): void {
    this.attempt.update((n) => n + 1);
  }

  constructor() {
    effect(() => {
      const slug = this.slug();
      const show = this.show();
      const key = `${slug}\u0000${show}\u0000${this.attempt()}`;
      if (!slug || key === this.resolving) {
        return;
      }
      this.resolving = key;
      this.hub.set(null);
      void this.news.resolve(slug, show || null).then((hub) => {
        // Ignore a slow answer for a hub the page has since left.
        if (this.resolving === key) {
          this.hub.set(hub);
          // The shell titled the tab with the raw route segment; a show is titled with its own name, as SSR does.
          if (hub.kind === "show" && hub.showName !== show) {
            this.seo.AddMetaTags({ title: hub.showName });
          }
        }
      });
    });
  }
}
