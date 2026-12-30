import { ChangeDetectionStrategy, Component } from "@angular/core";
import { SiteLoadingComponent } from "../site-loading/site-loading.component";
import { connectCatalogueHubSeo } from "../catalogue-hub-seo";
import { NewsHubListComponent } from "./news-hub-list.component";

/**
 * `/news/:slug` (the organisation: its shows and desk reports) or `/news/:slug/:show` (one of its NewsShows:
 * only that show's reports), RPP #1652. `slug` is always the outlet; the flat `/news/{show}` is dropped, so a
 * show name never resolves on its own. {@link NewsHubListComponent} looks the show up inside the organisation.
 * SEO asks Api `/pagedetails/news/{outlet}` for the organisation, `/pagedetails/news/{outlet}/{show}` for a show.
 */
import { LoadErrorComponent } from '../load-recovery/load-error.component';

@Component({
  selector: "app-news-hub",
  imports: [LoadErrorComponent, NewsHubListComponent, SiteLoadingComponent],
  templateUrl: "./news-hub.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewsHubComponent {
  private readonly hubSeo = connectCatalogueHubSeo("news");
  protected readonly slug = this.hubSeo.slug;
  protected readonly show = this.hubSeo.show;

  ngOnInit(): void {
    this.hubSeo.start();
  }
}
