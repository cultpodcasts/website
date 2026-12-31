import { ChangeDetectionStrategy, Component, inject, input, OnInit, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { FilmCandidateDto, FilmCandidatesResponse } from '@cultpodcasts/contracts';
import { CurationSubmitService } from '../curation-submit.service';
import { DiscoveryFilmChoice } from '../discovery-film-choice.interface';
import { DiscoveryResult } from '../discovery-result.interface';
import { FilmQuestionBase, FilmQuestionSubject } from '../film-question/film-question.base';

/**
 * "Is this a film?" on a discovery result (RedditPodcastPoster#2058). Shown only when the server says the result is
 * on a film podcast; anything else, a failure included, shows nothing. A press hands the film to the queue, which
 * attaches it when the curator saves; "Keep as podcast" is handed over the same way (website#941). Nothing is written from here. The card above already shows the result.
 */
@Component({
  selector: 'app-discovery-film-question',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule],
  templateUrl: '../film-question/film-question.component.html',
  styleUrl: '../film-question/film-question.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DiscoveryFilmQuestionComponent extends FilmQuestionBase implements OnInit {
  readonly result = input.required<DiscoveryResult>();
  readonly choice = input<DiscoveryFilmChoice | null | undefined>(null);
  readonly picked = output<FilmCandidateDto>();
  readonly kept = output<void>();
  readonly undone = output<void>();
  /** Held by the page, so a card that is rebuilt (a filter change) stays hidden. */
  readonly dismissed = input(false);
  readonly dismiss = output<void>();

  readonly canCreate = false;
  readonly canKeep = true;
  private readonly curation = inject(CurationSubmitService);
  private readonly carriesFilms = signal(false);

  async ngOnInit(): Promise<void> {
    if (this.dismissed() && !this.choice()) {
      return;
    }
    this.query.set(this.ownTitle());
    await this.search();
  }

  visible(): boolean {
    return !!this.choice() || (this.carriesFilms() && !this.dismissed());
  }

  about(): FilmQuestionSubject | null {
    return null;
  }

  chosen(): DiscoveryFilmChoice | null {
    return this.choice() ?? null;
  }

  hide(): void {
    this.dismiss.emit();
  }

  move(film?: FilmCandidateDto): void {
    if (film) {
      this.picked.emit(film);
    }
  }

  override keep(): void {
    this.kept.emit();
  }

  override undo(): void {
    this.undone.emit();
  }

  protected ownTitle(): string {
    return this.result().episodeName ?? '';
  }

  protected canSearch(): boolean {
    return true;
  }

  protected fetch(typed: string | null, limit: number) {
    return this.curation.getDiscoveryFilmCandidates(this.result().id, typed, limit);
  }

  protected override found(response: FilmCandidatesResponse): void {
    // Only the first answer decides: typed words are searched even where the podcast carries no films.
    if ((response as FilmCandidatesResponse & { carriesFilms?: boolean }).carriesFilms) {
      this.carriesFilms.set(true);
    }
  }
}
