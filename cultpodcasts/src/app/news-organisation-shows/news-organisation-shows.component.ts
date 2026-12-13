import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import { BrowseFacetScrollerDirective } from "../browse-facet-scroller.directive";
import { displayCatalogName } from "../display-catalog-name";
import { newsShowHubCommands } from "../catalogue-links";
import { NewsHubService, NewsOrganisationShow } from "../news-hub.service";

/**
 * The shows (brands) under a news organisation, linking to `/news/{organisation}/{show}` (RPP #1652). The organisation hub's list
 * already holds the shows' reports and the desk reports; this strip is how a reader reaches one show's hub.
 * Renders nothing for an organisation with no shows.
 */
@Component({
  selector: "app-news-organisation-shows",
  imports: [RouterLink, BrowseFacetScrollerDirective],
  templateUrl: "./news-organisation-shows.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewsOrganisationShowsComponent {
  readonly organisation = input.required<string>();
  protected readonly shows = signal<NewsOrganisationShow[]>([]);
  protected readonly displayCatalogName = displayCatalogName;
  private readonly news = inject(NewsHubService);
  private loaded = "";

  /** A show's hub is nested under its organisation. */
  protected showLink(show: NewsOrganisationShow): string[] {
    return newsShowHubCommands(this.organisation(), show.name);
  }

  constructor() {
    effect(() => {
      const organisation = this.organisation();
      if (organisation === this.loaded) {
        return;
      }
      this.loaded = organisation;
      this.shows.set([]);
      void this.news.organisationShows(organisation).then((shows) => {
        // Ignore a slow answer for an organisation the page has since left.
        if (this.loaded === organisation) {
          this.shows.set(shows);
        }
      });
    });
  }
}
