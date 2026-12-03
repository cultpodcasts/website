import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { MatDialog } from "@angular/material/dialog";
import { MatSnackBar } from "@angular/material/snack-bar";
import { Router, RouterLink } from "@angular/router";
import { MatButtonModule } from "@angular/material/button";
import { SiteLoadingComponent } from "../site-loading/site-loading.component";
import { EpisodeLoadingSkeletonComponent } from "../episode-loading-skeleton/episode-loading-skeleton.component";
import { PlayableDetailNewsComponent } from "../playable-detail-news/playable-detail-news.component";
import { connectKindEpisode } from "../kind-episode-page";
import { editCataloguePlayableFromPage } from "../catalogue-playable-edit";
import { CataloguePlayableKind } from "../catalogue-playable-kind.enum";
import { newsShowHubCommands } from "../catalogue-links";

@Component({
  selector: "app-news-report",
  templateUrl: "./news-report.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    SiteLoadingComponent,
    EpisodeLoadingSkeletonComponent,
    PlayableDetailNewsComponent,
  ],
})
export class NewsReportComponent {
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly page = connectKindEpisode({
    // `slug` is the outlet; a report under a show (`/news/{outlet}/{show}/{id}`) points back at that show's hub.
    parentHub: (slug, show) => slug ? (show ? newsShowHubCommands(slug, show) : ["/news", slug]) : null,
    seoName: (_episode, slug) => slug,
    contentKind: "NewsReport",
  });
  protected readonly slug = this.page.slug;
  protected readonly episode = this.page.episode;
  protected readonly isLoading = this.page.isLoading;
  protected readonly isEpisode = this.page.isEpisode;
  protected readonly showEpisodeSkeleton = this.page.showEpisodeSkeleton;
  protected readonly parentHub = this.page.parentHub;
  protected readonly displayCatalogName = this.page.displayCatalogName;

  ngOnInit(): void {
    this.page.start();
  }

  /** Curator Edit: the news report dialog (newsreport/{id}), then Review on `/episodes`. */
  editReport(reportId: string): void {
    editCataloguePlayableFromPage(this.dialog, this.snackBar, this.router, CataloguePlayableKind.NewsReport, reportId);
  }
}
