import { ChangeDetectionStrategy, Component, computed, effect, inject, Injector, input, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { filmPageCommands } from '../catalogue-links';
import { CataloguePlayableKind } from '../catalogue-playable-kind.enum';
import { CurationSubmitService } from '../curation-submit.service';
import { MoveEpisodeToFilmDialogClose, MoveEpisodeToFilmDialogData } from '../episode-film-move.interface';
import { parseFilmExternalId } from '../film-external-id.util';
import { MoveEpisodeToFilmDialogComponent, filmsMatchingExternalId } from '../move-episode-to-film-dialog/move-episode-to-film-dialog.component';
import { ODataService } from '../odata.service';
import { contentKindEquals, escapedOData, normalizePlayableHit } from '../playable-search-hit';
import { runtimeLabel } from '../runtime-label.util';
import { SearchResult } from '../search-result.interface';
import { episodeImageUrl } from '../search-result-links';
import { SearchSuggestionsService } from '../search-suggestions.service';
import { environment } from './../../environments/environment';
import { rankFilms } from './film-question-ranking';

const SEARCH_TOP = 50;
const BEST_FEW = 5;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * "Is this a film?" on a film podcast's episode page (RedditPodcastPoster#2058). Curators only, and only when the
 * podcast carries films. Searches the catalogue's films from the episode title, ranks them, and hands the curator's
 * choice to the existing Move to film confirmation. Nothing is written by this panel itself.
 */
@Component({
  selector: 'app-film-question',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule],
  templateUrl: './film-question.component.html',
  styleUrl: './film-question.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FilmQuestionComponent {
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
  readonly query = signal('');
  readonly films = signal<SearchResult[]>([]);
  readonly state = signal<'searching' | 'done' | 'failed'>('searching');
  readonly showAll = signal(false);
  private readonly ranked = computed(() => rankFilms(this.episode(), this.films()));
  readonly total = computed(() => this.ranked().length);
  readonly shown = computed(() => this.showAll() ? this.ranked() : this.ranked().slice(0, BEST_FEW));

  private version = 0;
  private askedId: string | null = null;

  protected readonly runtime = runtimeLabel;
  protected readonly image = (item: SearchResult) => episodeImageUrl(item)?.toString();
  protected readonly year = (item: SearchResult) => new Date(item.release).getUTCFullYear() || null;
  protected readonly subjects = (item: SearchResult) =>
    (item.subjects ?? []).filter(s => !s.startsWith('_')).join(', ');

  constructor() {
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

  /** A film, IMDb or TMDB id finds that film; anything else is searched as words. */
  async search(): Promise<void> {
    const version = ++this.version;
    const text = this.query().trim();
    this.state.set('searching');
    this.showAll.set(false);
    try {
      const films = await this.find(text);
      if (version === this.version) {
        this.films.set(films);
        this.state.set('done');
      }
    } catch (e) {
      console.error('Film search failed.', e);
      if (version === this.version) {
        this.films.set([]);
        this.state.set('failed');
      }
    }
  }

  private async find(text: string): Promise<SearchResult[]> {
    if (!text) {
      return [];
    }
    if (GUID.test(text)) {
      return this.query$('', text.toLowerCase());
    }
    const external = parseFilmExternalId(text);
    if (external) {
      const id = String(Object.values(external)[0]);
      const suggestions = this.injector.get(SearchSuggestionsService);
      const found = await suggestions.suggest(id, 10, 'film', { allExactNames: true });
      const matches = filmsMatchingExternalId(id, found).filter(f => !!f.itemId);
      const byId = await Promise.all(matches.map(f => this.query$('', f.itemId!)));
      // A bare number may also be a film's name.
      if (byId.length > 0 || text.includes('/')) {
        return byId.flat();
      }
    }
    return this.query$(text);
  }

  private async query$(search: string, id?: string): Promise<SearchResult[]> {
    const kind = contentKindEquals(CataloguePlayableKind.Film);
    const response = await firstValueFrom(this.injector.get(ODataService).getEntities<SearchResult>(
      new URL('/search', environment.api).toString(),
      {
        search,
        filter: id ? `${kind} and (id eq '${escapedOData(id)}')` : kind,
        searchMode: 'any',
        queryType: 'simple',
        count: false,
        skip: 0,
        top: SEARCH_TOP,
        facets: [],
        orderby: ''
      }));
    return response.entities.map(hit => normalizePlayableHit(hit));
  }

  hide(): void {
    this.version++;
    this.podcastId.set(null);
  }

  /** Opens the Move to film confirmation: with a film to add to, or without one to make a new film. */
  move(film?: SearchResult): void {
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
      ...(film ? { film: { id: film.id, name: film.episodeTitle } } : {})
    };
    this.dialog.open<MoveEpisodeToFilmDialogComponent, MoveEpisodeToFilmDialogData, MoveEpisodeToFilmDialogClose>(
      MoveEpisodeToFilmDialogComponent, { data, disableClose: true, autoFocus: true, width: '90%', maxWidth: '600px' })
      .afterClosed().subscribe(result => {
        if (!result?.moved || !result.filmId || !result.name) {
          return;
        }
        this.hide();
        this.injector.get(MatSnackBar).open(result.merged ? 'Merged into film' : 'Moved to film', 'Ok', { duration: 10000 });
        void this.router.navigate(filmPageCommands(result.name, result.filmId));
      });
  }
}
