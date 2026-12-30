import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { NgTemplateOutlet } from "@angular/common";
import { MatButtonModule } from "@angular/material/button";
import { MatDialog } from "@angular/material/dialog";
import { RouterLink } from "@angular/router";
import { MatSnackBar } from "@angular/material/snack-bar";
import { Router } from "@angular/router";
import { SiteLoadingComponent } from "../site-loading/site-loading.component";
import { EpisodeLoadingSkeletonComponent } from "../episode-loading-skeleton/episode-loading-skeleton.component";
import { PlayableDetailFilmComponent } from "../playable-detail-film/playable-detail-film.component";
import { connectKindEpisode } from "../kind-episode-page";
import { findFilmByName } from "../film-by-name";
import { ODataService } from "../odata.service";
import { editCataloguePlayableFromPage } from "../catalogue-playable-edit";
import { CataloguePlayableKind } from "../catalogue-playable-kind.enum";
import { FilmTrailersComponent } from "../film-trailers/film-trailers.component";

/**
 * /film/{title} (and the older /film/{title}/{short id}): film detail leaf + shared shell. Curator Edit opens
 * the film dialog (film/{id}); Post Film uses the shared publish dialog (GET episode/{id}, POST film/{id}/publish). Projected into the shell
 * under the hero, above the related rails, the Trailers rail shows the film's trailers from its search document.
 */
@Component({
  selector: "app-film-page",
  templateUrl: "./film-page.component.html",
  styleUrl: "./film-page.component.sass",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, RouterLink,MatButtonModule, SiteLoadingComponent, EpisodeLoadingSkeletonComponent, PlayableDetailFilmComponent, FilmTrailersComponent],
})
export class FilmPageComponent {
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly oData = inject(ODataService);
  private readonly page = connectKindEpisode({
    parentHub: () => null,
    seoName: (episode) => episode.episodeTitle || "Film",
    contentKind: "Film",
    findByName: (name) => findFilmByName(this.oData, name),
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

  /** Curator Edit: the film dialog (film/{id}), then Review on `/episodes`. */
  editFilm(filmId: string): void {
    editCataloguePlayableFromPage(this.dialog, this.snackBar, this.router, CataloguePlayableKind.Film, filmId);
  }
}
