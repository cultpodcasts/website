import { ChangeDetectionStrategy, Component, computed, effect, inject, Injector, input, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { FilmCandidateDto } from '@cultpodcasts/contracts';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { filmPageCommands } from '../catalogue-links';
import { CataloguePlayableKind } from '../catalogue-playable-kind.enum';
import { CurationSubmitService } from '../curation-submit.service';
import { MoveEpisodeToFilmDialogClose, MoveEpisodeToFilmDialogData } from '../episode-film-move.interface';
import { MoveEpisodeToFilmDialogComponent } from '../move-episode-to-film-dialog/move-episode-to-film-dialog.component';
import { SearchResult } from '../search-result.interface';
import { episodeImageUrl } from '../search-result-links';
import { environment } from './../../environments/environment';
import { FilmQuestionBase, FilmQuestionSubject } from './film-question.base';

/**
 * "Is this a film?" on a film podcast's episode page (RedditPodcastPoster#2058). Curators only, and only when the
 * podcast carries films. Shows the server's ranked film candidates for the episode, and hands the curator's
 * choice to the existing Move to film confirmation. Nothing is written by this panel itself.
 */
@Component({
  selector: 'app-film-question',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule],
  templateUrl: './film-question.component.html',
  styleUrl: './film-question.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FilmQuestionComponent extends FilmQuestionBase {
  readonly episode = input.required<SearchResult>();

  private readonly injector = inject(Injector);
  private readonly auth = inject(AuthServiceWrapper);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly roles = toSignal(this.auth.roles, { initialValue: [] as string[] });
  private readonly canAsk = computed(() => {
    const kind = this.episode().contentKind;
    return environment.catalogueParentCuration.edit && this.roles().includes('Curator') &&
      (!kind || kind === CataloguePlayableKind.Episode);
  });

  /** Set once the episode's podcast is known to carry films. */
  readonly podcastId = signal<string | null>(null);
  private askedId: string | null = null;

  readonly canCreate = true;
  readonly canKeep = false;

  constructor() {
    super();
    effect(() => {
      const episode = this.episode();
      const id = this.canAsk() ? episode.id : null;
      if (id === this.askedId) {
        return;
      }
      this.askedId = id;
      untracked(() => void this.ask(id ? episode : null));
    });
  }

  private async ask(episode: SearchResult | null): Promise<void> {
    const version = ++this.version;
    this.podcastId.set(null);
    this.films.set([]);
    if (!episode) {
      return;
    }
    let podcastId: string | undefined;
    try {
      const podcast = await firstValueFrom(
        this.injector.get(CurationSubmitService).getPodcast(episode.podcastName, episode.id));
      podcastId = podcast?.carriesFilms ? podcast.id : undefined;
    } catch (e) {
      console.error('Could not read the podcast, so the film question is not asked.', e);
    }
    if (version !== this.version || !podcastId) {
      return;
    }
    this.podcastId.set(podcastId);
    this.query.set(episode.episodeTitle);
    await this.search();
  }

  visible(): boolean {
    return !!this.podcastId();
  }

  about(): FilmQuestionSubject {
    const episode = this.episode();
    const year = new Date(episode.release).getUTCFullYear() || '';
    return {
      image: episodeImageUrl(episode)?.toString(),
      title: episode.episodeTitle,
      meta: `${year} · ${this.runtime(episode.duration)}`,
      subjects: this.subjects(episode),
      description: episode.episodeDescription
    };
  }

  chosen(): { name?: string; keepAsPodcast?: boolean } | null {
    return null;
  }

  protected ownTitle(): string {
    return this.episode().episodeTitle;
  }

  protected canSearch(): boolean {
    return !!this.podcastId();
  }

  protected fetch(typed: string | null, limit: number) {
    return this.injector.get(CurationSubmitService).getFilmCandidates(this.podcastId()!, this.episode().id, typed, limit);
  }

  hide(): void {
    this.version++;
    this.podcastId.set(null);
  }

  /** Opens the Move to film confirmation: with a film to add to, or without one to make a new film. */
  move(film?: FilmCandidateDto): void {
    const podcastId = this.podcastId();
    const episode = this.episode();
    if (!podcastId) {
      return;
    }
    const data: MoveEpisodeToFilmDialogData = {
      podcastId,
      episodeId: episode.id,
      episodeTitle: episode.episodeTitle,
      release: episode.release,
      ...(film ? { film: { id: film.id, name: film.name } } : {})
    };
    this.dialog.open<MoveEpisodeToFilmDialogComponent, MoveEpisodeToFilmDialogData, MoveEpisodeToFilmDialogClose>(
      MoveEpisodeToFilmDialogComponent, { data, disableClose: true, autoFocus: true, width: '90%', maxWidth: '600px' })
      .afterClosed().subscribe(result => {
        if (!result?.moved || !result.filmId || !result.name) {
          return;
        }
        this.hide();
        this.injector.get(MatSnackBar).open(result.merged ? 'Merged into film' : 'Moved to film', 'Ok', { duration: 10000 });
        void this.router.navigate(filmPageCommands(result.name));
      });
  }
}
