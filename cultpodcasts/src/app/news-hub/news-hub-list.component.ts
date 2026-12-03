import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from "@angular/core";
import { SeriesHubComponent } from "../series-hub/series-hub.component";
import { SiteLoadingComponent } from "../site-loading/site-loading.component";
import { NewsHub, NewsHubService } from "../news-hub.service";
import { SeoService } from "../seo.service";

/**
 * Resolves `/news/{slug}` to an organisation or a show, then renders the hub list for it. The list waits for
 * the answer so it loads once, with the right filter: organisation `seriesName`, or the show's `newsShowId`.
 * Runs in the deferred part of the page only, so server render stays the loading placeholder (and its SEO).
 */
@Component({
  selector: "app-news-hub-list",
  imports: [SeriesHubComponent, SiteLoadingComponent],
  templateUrl: "./news-hub-list.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewsHubListComponent {
  readonly slug = input.required<string>();
  private readonly hub = signal<NewsHub | null>(null);
  protected readonly resolved = computed(() => this.hub() !== null);
  /** The show's own name for its heading (the URL may be a lower-case slug), else the slug. */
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

  constructor() {
    effect(() => {
      const slug = this.slug();
      if (!slug || slug === this.resolving) {
        return;
      }
      this.resolving = slug;
      this.hub.set(null);
      void this.news.resolve(slug).then((hub) => {
        // Ignore a slow answer for a slug the page has since left.
        if (this.resolving === slug) {
          this.hub.set(hub);
          // The shell titled the tab with the raw route slug; a show is titled with its own name, as SSR does.
          if (hub.kind === "show" && hub.showName !== slug) {
            this.seo.AddMetaTags({ title: hub.showName });
          }
        }
      });
    });
  }
}
