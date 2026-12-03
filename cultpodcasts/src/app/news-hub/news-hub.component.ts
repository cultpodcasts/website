import { ChangeDetectionStrategy, Component } from "@angular/core";
import { SiteLoadingComponent } from "../site-loading/site-loading.component";
import { connectCatalogueHubSeo } from "../catalogue-hub-seo";
import { NewsHubListComponent } from "./news-hub-list.component";

/**
 * `/news/:slug`: one route for both news hubs. The slug is a news organisation (its shows and desk reports)
 * or a NewsShow (only that show's reports); {@link NewsHubListComponent} tells them apart.
 * SEO asks Api `/pagedetails/news/{slug}` for either: the Api resolves organisation vs show from the name.
 */
@Component({
  selector: "app-news-hub",
  imports: [NewsHubListComponent, SiteLoadingComponent],
  templateUrl: "./news-hub.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewsHubComponent {
  private readonly hubSeo = connectCatalogueHubSeo("news");
  protected readonly slug = this.hubSeo.slug;

  ngOnInit(): void {
    this.hubSeo.start();
  }
}
