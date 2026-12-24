import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  OnInit,
  output,
  signal,
  viewChild
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { NewsReportNewsShowMoveResponse, NewsShowDto } from '@cultpodcasts/contracts';
import { Observable } from 'rxjs';
import { CurationSubmitService } from '../curation-submit.service';

let nextId = 0;

/** What was last sent, so Retry re-sends exactly it (a move to a show, or the return to the desk). */
type LastCommand = { kind: 'move'; showId: string; showName: string } | { kind: 'clear' };

/**
 * Move one news report to a news show of its organisation, or return it to the organisation's desk (RPP #1644,
 * #1944). Lists the shows from `GET newsorganisation/{id}/shows`, sends `POST newsshow/{id}/reports/move` or
 * `POST newsshow/reports/clear` with this report's id, and reports the command outcome. CQRS: the 202 is an
 * outcome, not the report, so this control never binds it as the report: the host re-fetches the report on
 * `changed` and binds that body.
 */
@Component({
  selector: 'app-news-show-move',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, MatProgressSpinnerModule],
  templateUrl: './news-show-move.component.html',
  styleUrl: './news-show-move.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NewsShowMoveComponent implements OnInit {
  readonly reportId = input.required<string>();
  readonly newsOrganisationId = input.required<string>();
  readonly newsOrganisationName = input<string>('');
  /** The report's current news show, from `GET newsreport/{id}` (absent or null: the report is on the desk). */
  readonly currentShowId = input<string | null | undefined>(null);
  readonly currentShowName = input<string | null | undefined>(null);
  /** True while the host is saving or busy elsewhere. */
  readonly disabled = input<boolean>(false);
  /** Emits the accepted (202) outcome once the move or return has been written. */
  readonly changed = output<NewsReportNewsShowMoveResponse>();

  /** True from the POST until it is answered, so the host can hold its own actions. */
  readonly sending = output<boolean>();

  private readonly curation = inject(CurationSubmitService);
  private readonly injector = inject(Injector);
  private readonly outcomeRegion = viewChild<ElementRef<HTMLElement>>('outcomeRegion');

  protected readonly uid = `news-show-move-${nextId++}`;
  protected readonly shows = signal<NewsShowDto[]>([]);
  protected readonly isLoadingShows = signal(true);
  protected readonly showsFailed = signal(false);
  protected readonly selectedId = signal('');
  protected readonly isSending = signal(false);
  protected readonly status = signal('');
  protected readonly error = signal('');
  protected readonly canRetry = signal(false);
  /** On the desk when the fetched report carries no news show; Return to desk has nothing to do then. */
  protected readonly onDesk = computed(() => !this.currentShowId());

  protected readonly busy = computed(() => this.isSending() || this.disabled());
  protected readonly canMove = computed(() => !this.busy() && !!this.selectedId() && this.shows().length > 0);
  protected readonly canReturn = computed(() => !this.busy() && !this.onDesk());
  protected readonly hasOutcome = computed(() => !!this.status() || !!this.error());
  protected readonly selectDescribedBy = computed(() => `${this.uid}-help`);
  protected readonly actionDescribedBy = computed(() =>
    this.error() ? `${this.uid}-help ${this.uid}-error` : `${this.uid}-help`);

  private last: LastCommand | null = null;

  ngOnInit(): void {
    this.curation.getNewsOrganisationShows(this.newsOrganisationId()).subscribe({
      next: (shows) => {
        // The API refuses a removed show as a target.
        this.shows.set((shows ?? []).filter((s) => !s.removed));
        this.isLoadingShows.set(false);
      },
      error: (e: unknown) => {
        console.error(e);
        this.showsFailed.set(true);
        this.isLoadingShows.set(false);
        this.error.set('Could not load this organisation\'s news shows. Return to desk is still available.');
      }
    });
  }

  protected onSelect(value: string): void {
    this.selectedId.set(value);
  }

  protected move(): void {
    const showId = this.selectedId();
    const show = this.shows().find((s) => s.id === showId);
    if (!show || !this.canMove()) {
      return;
    }
    this.send({ kind: 'move', showId, showName: show.name });
  }

  protected returnToDesk(): void {
    if (!this.canReturn()) {
      return;
    }
    this.send({ kind: 'clear' });
  }

  protected retry(): void {
    if (this.last && !this.busy()) {
      this.send(this.last);
    }
  }

  private send(command: LastCommand): void {
    if (this.isSending()) {
      return;
    }
    this.last = command;
    this.isSending.set(true);
    this.sending.emit(true);
    this.status.set('');
    this.error.set('');
    this.canRetry.set(false);
    const request = { reportIds: [this.reportId()] };
    const call: Observable<HttpResponse<NewsReportNewsShowMoveResponse>> = command.kind === 'move'
      ? this.curation.postNewsReportsToNewsShow(command.showId, request)
      : this.curation.postNewsReportsClearNewsShow(request);
    call.subscribe({
      next: (resp) => {
        this.isSending.set(false);
        this.sending.emit(false);
        this.onAccepted(command, resp.body);
      },
      error: (e: unknown) => {
        this.isSending.set(false);
        this.sending.emit(false);
        this.onRefused(command, e);
      }
    });
  }

  private onAccepted(command: LastCommand, outcome: NewsReportNewsShowMoveResponse | null): void {
    const id = this.reportId();
    const already = outcome?.alreadyMovedReportIds?.includes(id) ?? false;
    if (command.kind === 'move') {
      const name = outcome?.targetNewsShowName || command.showName;
      this.status.set(already ? `This report was already on ${name}.` : `Moved to ${name}.`);
    } else {
      this.status.set(already ? 'This report was already on the desk.' : 'Returned to the desk.');
    }
    this.focusOutcome();
    this.changed.emit(outcome ?? {
      movedReportIds: [], alreadyMovedReportIds: [], notFoundReportIds: [], conflictReportIds: []
    });
  }

  private onRefused(command: LastCommand, e: unknown): void {
    console.error(e);
    const http = e instanceof HttpErrorResponse ? e : null;
    const body = (http?.error ?? null) as Partial<NewsReportNewsShowMoveResponse> & { message?: string } | string | null;
    const outcome = body && typeof body === 'object' ? body : null;
    const id = this.reportId();
    const apiMessage = (outcome?.error || outcome?.message || (typeof body === 'string' ? body : '') || '').trim();
    const target = command.kind === 'move' ? command.showName : 'the desk';
    let message: string;
    if (outcome?.notFoundReportIds?.includes(id)) {
      message = 'This report was not found, so nothing was changed. It may have been deleted or moved elsewhere.';
    } else if (outcome?.conflictReportIds?.includes(id)) {
      message = apiMessage || (command.kind === 'move'
        ? `This report cannot move to ${outcome.targetNewsShowName || target}. Nothing was changed.`
        : 'This report cannot return to the desk. Nothing was changed.');
    } else if (http?.status === 400) {
      message = apiMessage || 'The request was not valid. Nothing was changed.';
    } else if (http?.status === 500) {
      message = `${apiMessage || 'The move did not finish.'} Send it again to resume.`;
    } else {
      message = apiMessage || 'The move failed. Nothing was confirmed.';
    }
    const retryable = outcome?.retryable === true || http?.status === 500 || !http || http.status === 0;
    this.error.set(message);
    this.canRetry.set(retryable);
    this.focusOutcome();
  }

  /** Move focus to the outcome so a keyboard or screen-reader user lands on it after the button disables. */
  private focusOutcome(): void {
    afterNextRender(() => this.outcomeRegion()?.nativeElement.focus(), { injector: this.injector });
  }
}
