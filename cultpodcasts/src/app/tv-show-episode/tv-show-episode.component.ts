import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { MatButtonModule } from "@angular/material/button";
import { MatDialog } from "@angular/material/dialog";
import { MatSnackBar } from "@angular/material/snack-bar";
import { Router, RouterLink } from "@angular/router";
import { editCataloguePlayableFromPage } from "../catalogue-playable-edit";
import { CataloguePlayableKind } from "../catalogue-playable-kind.enum";
import { SiteLoadingComponent } from "../site-loading/site-loading.component";
import { EpisodeLoadingSkeletonComponent } from "../episode-loading-skeleton/episode-loading-skeleton.component";
import { PlayableDetailTvComponent } from "../playable-detail-tv/playable-detail-tv.component";
import { connectKindEpisode } from "../kind-episode-page";
import { newsShowHubCommands } from "../catalogue-links";

@Component({
  selector: "app-tv-show-episode",
  templateUrl: "./tv-show-episode.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    SiteLoadingComponent,
    EpisodeLoadingSkeletonComponent,
    PlayableDetailTvComponent,
  ],
})
export class TvShowEpisodeComponent {
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly page = connectKindEpisode({
    // `/news/{org}/{show}/{id}` (RPP #1414): a show an organisation owns points back at its nested hub.
    parentHub: (slug, _show, organisation) => slug ? (organisation ? newsShowHubCommands(organisation, slug) : ["/tv", slug]) : null,
    seoName: (_episode, slug) => slug,
    contentKind: "TvShowEpisode",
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

  /** Curator Edit: the TV episode dialog, then Review on `/episodes`. */
  editEpisode(episodeId: string): void {
    editCataloguePlayableFromPage(this.dialog, this.snackBar, this.router, CataloguePlayableKind.TvShowEpisode, episodeId);
  }
}
