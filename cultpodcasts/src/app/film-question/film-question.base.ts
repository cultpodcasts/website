import { computed, Directive, signal } from '@angular/core';
import type { FilmCandidateDto, FilmCandidatesResponse } from '@cultpodcasts/contracts';
import { firstValueFrom, Observable } from 'rxjs';
import { runtimeLabel } from '../runtime-label.util';

/** The most films one request can return (the server's cap). */
const LIMIT = 200;
const BEST_FEW = 5;

/** The item the film question is about, where the panel has to show it (the episode page). */
export interface FilmQuestionSubject {
  image?: string;
  title: string;
  meta: string;
  subjects: string;
  description?: string;
}

let panels = 0;

/**
 * The search, results and states behind "Is this a film?" (RedditPodcastPoster#2058), shared by the episode page
 * and discovery review: one template, two hosts. It writes nothing; what a press does is the host's business.
 */
@Directive()
export abstract class FilmQuestionBase {
  readonly query = signal('');
  readonly films = signal<FilmCandidateDto[]>([]);
  /** Every match on the server, which can be more than the films fetched. */
  readonly total = signal(0);
  readonly state = signal<'searching' | 'done' | 'failed'>('searching');
  readonly showAll = signal(false);
  readonly shown = computed(() => this.showAll() ? this.films() : this.films().slice(0, BEST_FEW));

  protected readonly headingId = `film-question-heading-${++panels}`;
  protected readonly runtime = runtimeLabel;
  protected readonly subjects = (item: { subjects?: string[] }) =>
    (item.subjects ?? []).filter(s => !s.startsWith('_')).join(', ');

  /** Bumped to drop the answer of a search that has been overtaken. */
  protected version = 0;

  /** Whether the panel is on the page at all. */
  abstract visible(): boolean;
  abstract about(): FilmQuestionSubject | null;
  /** The answer given but not yet saved, where the host saves later. */
  abstract chosen(): { name?: string; keepAsPodcast?: boolean } | null;
  abstract readonly canCreate: boolean;
  /** Whether "Keep as podcast" can be answered here. */
  abstract readonly canKeep: boolean;
  abstract hide(): void;
  /** A press on a film, or without one on "Create a new film". */
  abstract move(film?: FilmCandidateDto): void;
  keep(): void {}
  undo(): void {}

  /** The item's own title: searched for by the server when nothing else is typed. */
  protected abstract ownTitle(): string;
  protected abstract canSearch(): boolean;
  protected abstract fetch(typed: string | null, limit: number): Observable<FilmCandidatesResponse>;
  protected found(_response: FilmCandidatesResponse): void {}

  /** Typed words or a film, IMDb or TMDB id; the item's own title is left to the server. */
  async search(): Promise<void> {
    if (!this.canSearch()) {
      return;
    }
    const version = ++this.version;
    const text = this.query().trim();
    const typed = text && text !== this.ownTitle().trim() ? text : null;
    this.state.set('searching');
    this.showAll.set(false);
    try {
      const response = await firstValueFrom(this.fetch(typed, LIMIT));
      if (version === this.version) {
        this.films.set(response.films);
        this.total.set(response.total);
        this.state.set('done');
        this.found(response);
      }
    } catch (e) {
      console.warn('Film search failed.', e);
      if (version === this.version) {
        this.films.set([]);
        this.total.set(0);
        this.state.set('failed');
      }
    }
  }
}
