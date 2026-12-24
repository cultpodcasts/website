import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
  viewChild
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { NewsReportNewsShowMoveResponse, NewsShowDto } from '@cultpodcasts/contracts';
import { catchError, map, mergeMap, Observable, of, Subject } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CurationSubmitService } from '../curation-submit.service';

let nextId = 0;

/** The API accepts 1-500 report ids per request. */
export const maxReportsPerMove = 500;

/** At most this many `GET newsreport/{id}` reads run at once. */
export const maxConcurrentReportReads = 8;

export interface SelectedNewsReport {
  id: string;
  title: string;
}

type Organisation = { id: string; name: string };
type Outcome = 'moved' | 'already' | 'notFound' | 'conflict' | 'untouched';
type Command = { kind: 'move'; showId: string; showName: string } | { kind: 'clear' };
/** A command with the reports it was sent for: Retry, the outcome lines and the re-read use these, not the live selection. */
type LastCommand = Command & { reports: readonly SelectedNewsReport[] };

/**
 * Move several selected news reports to one news show of their organisation, or return them to the desk
 * (RPP #1644, #1945). The selection must belong to ONE organisation: each report's organisation is read from
 * `GET newsreport/{id}`, and a selection that spans organisations is refused here with a message naming them
 * (nothing is sent). Sends `POST newsshow/{id}/reports/move` or `POST newsshow/reports/clear` with every selected
 * id and reports each report's outcome. CQRS: the 202 is a command outcome, never bound as a report; the host
 * re-GETs the reports it shows when `changed` fires.
 */
@Component({
  selector: 'app-news-reports-move',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, MatProgressSpinnerModule],
  templateUrl: './news-reports-move.component.html',
  styleUrl: './news-reports-move.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NewsReportsMoveComponent {
  readonly reports = input.required<readonly SelectedNewsReport[]>();
  /** True while the host is busy elsewhere. */
  readonly disabled = input<boolean>(false);
  /** Emits the accepted (202) command outcome so the host can re-GET the reports and prune its selection. */
  readonly changed = output<NewsReportNewsShowMoveResponse>();

  /** True from the POST until it is answered, so the host can hold the selection still. */
  readonly sending = output<boolean>();

  /** Ids the host should re-GET after an unfinished (500 or no answer) move, which may have written some of them. */
  readonly refetch = output<string[]>();
  /** The curator dismissed the panel. */
  readonly closed = output<void>();

  private readonly curation = inject(CurationSubmitService);
  private readonly injector = inject(Injector);
  private readonly outcomeRegion = viewChild<ElementRef<HTMLElement>>('outcomeRegion');

  protected readonly uid = `news-reports-move-${nextId++}`;
  /** Organisation per report id; `null` when it could not be read. Absent while being read. */
  private readonly organisationOf = signal<Record<string, Organisation | null>>({});
  private readonly requested = new Set<string>();
  private readonly reportReads = new Subject<string>();
  protected readonly shows = signal<NewsShowDto[]>([]);
  protected readonly isLoadingShows = signal(false);
  protected readonly showsFailed = signal(false);
  protected readonly selectedShowId = signal('');
  protected readonly isSending = signal(false);
  protected readonly summary = signal('');
  protected readonly error = signal('');
  protected readonly canRetry = signal(false);
  protected readonly lines = signal<{ title: string; outcome: Outcome; text: string }[]>([]);

  protected readonly isResolving = computed(() =>
    this.reports().some((r) => !(r.id in this.organisationOf())));
  protected readonly unreadable = computed(() =>
    this.reports().filter((r) => this.organisationOf()[r.id] === null));
  protected readonly organisations = computed<Organisation[]>(() => {
    const map = new Map<string, Organisation>();
    for (const r of this.reports()) {
      const o = this.organisationOf()[r.id];
      if (o) {
        map.set(o.id, o);
      }
    }
    return [...map.values()];
  });
  protected readonly spansOrganisations = computed(() => this.organisations().length > 1);
  protected readonly organisation = computed(() =>
    !this.isResolving() && this.unreadable().length === 0 && this.organisations().length === 1
      ? this.organisations()[0] : null);
  protected readonly tooMany = computed(() => this.reports().length > maxReportsPerMove);
  protected readonly ready = computed(() => !!this.organisation() && !this.tooMany());
  protected readonly busy = computed(() => this.isSending() || this.disabled());
  protected readonly canMove = computed(() =>
    this.ready() && !this.busy() && !!this.selectedShowId() && this.shows().length > 0);
  protected readonly canReturn = computed(() => this.ready() && !this.busy());
  protected readonly blockedMessage = computed(() => {
    if (this.tooMany()) {
      return `Select at most ${maxReportsPerMove} reports to move at once.`;
    }
    if (this.isResolving()) {
      return '';
    }
    if (this.spansOrganisations()) {
      const names = this.organisations().map((o) => o.name || 'Unknown').join(', ');
      return `The selected reports belong to different news organisations (${names}). Select reports of one organisation to move them to its show.`;
    }
    if (this.unreadable().length > 0) {
      return `Could not read the news organisation of ${this.unreadable().map((r) => r.title).join(', ')}. Nothing was changed. Clear the selection and try again.`;
    }
    return '';
  });
  protected readonly describedBy = computed(() => {
    const ids = [`${this.uid}-help`];
    if (this.error()) {
      ids.push(`${this.uid}-error`);
    }
    return ids.join(' ');
  });

  private last: LastCommand | null = null;
  private loadedShowsFor: string | null = null;

  constructor() {
    this.reportReads.pipe(
      mergeMap((reportId) => this.curation.getNewsReport(reportId).pipe(
        map((dto) => ({
          reportId,
          organisation: dto?.newsOrganisationId
            ? { id: dto.newsOrganisationId, name: dto.newsOrganisationName ?? '' }
            : null
        })),
        catchError((e: unknown) => {
          console.error(e);
          return of({ reportId, organisation: null });
        })
      ), maxConcurrentReportReads),
      takeUntilDestroyed()
    ).subscribe(({ reportId, organisation }) =>
      this.organisationOf.update((m) => ({ ...m, [reportId]: organisation })));
    effect(() => {
      const missing = this.reports().filter((r) => !this.requested.has(r.id));
      untracked(() => missing.forEach((r) => this.resolve(r.id)));
    });
    effect(() => {
      const org = this.ready() ? this.organisation() : null;
      untracked(() => {
        if (org && org.id !== this.loadedShowsFor) {
          this.loadShows(org.id);
        }
      });
    });
  }

  private resolve(reportId: string): void {
    this.requested.add(reportId);
    this.reportReads.next(reportId);
  }

  private loadShows(organisationId: string): void {
    this.loadedShowsFor = organisationId;
    this.shows.set([]);
    this.selectedShowId.set('');
    this.showsFailed.set(false);
    this.isLoadingShows.set(true);
    this.curation.getNewsOrganisationShows(organisationId).subscribe({
      next: (shows) => {
        if (this.loadedShowsFor !== organisationId) {
          return;
        }
        // The API refuses a removed show as a target.
        this.shows.set((shows ?? []).filter((s) => !s.removed));
        this.isLoadingShows.set(false);
      },
      error: (e: unknown) => {
        console.error(e);
        if (this.loadedShowsFor !== organisationId) {
          return;
        }
        this.showsFailed.set(true);
        this.isLoadingShows.set(false);
        this.error.set('Could not load this organisation\'s news shows. Return to desk is still available.');
      }
    });
  }

  protected close(): void {
    this.closed.emit();
  }

  protected onSelect(value: string): void {
    this.selectedShowId.set(value);
  }

  protected move(): void {
    const showId = this.selectedShowId();
    const show = this.shows().find((s) => s.id === showId);
    if (!show || !this.canMove()) {
      return;
    }
    this.send({ kind: 'move', showId, showName: show.name, reports: [...this.reports()] });
  }

  protected returnToDesk(): void {
    if (!this.canReturn()) {
      return;
    }
    this.send({ kind: 'clear', reports: [...this.reports()] });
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
    this.summary.set('');
    this.error.set('');
    this.lines.set([]);
    this.canRetry.set(false);
    const request = { reportIds: command.reports.map((r) => r.id) };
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

  private target(command: LastCommand, outcome: Partial<NewsReportNewsShowMoveResponse> | null): string {
    return command.kind === 'move' ? (outcome?.targetNewsShowName || command.showName) : 'the desk';
  }

  private describe(command: LastCommand, outcome: Partial<NewsReportNewsShowMoveResponse> | null, refused: boolean) {
    const target = this.target(command, outcome);
    const has = (list: string[] | null | undefined, id: string) => !!list?.includes(id);
    return command.reports.map((r) => {
      let kind: Outcome;
      let text: string;
      if (has(outcome?.notFoundReportIds, r.id)) {
        kind = 'notFound';
        text = 'was not found. It may have been deleted.';
      } else if (has(outcome?.conflictReportIds, r.id)) {
        kind = 'conflict';
        text = command.kind === 'move'
          ? `cannot move to ${target}.`
          : 'cannot return to the desk.';
      } else if (has(outcome?.alreadyMovedReportIds, r.id)) {
        kind = 'already';
        text = `was already on ${target}.`;
      } else if (has(outcome?.movedReportIds, r.id)) {
        kind = 'moved';
        text = `moved to ${target}.`;
      } else {
        kind = 'untouched';
        text = refused ? 'was not changed.' : 'was not confirmed by the response.';
      }
      return { title: r.title, outcome: kind, text };
    });
  }

  private onAccepted(command: LastCommand, outcome: NewsReportNewsShowMoveResponse | null): void {
    const lines = this.describe(command, outcome, false);
    const count = (k: Outcome) => lines.filter((l) => l.outcome === k).length;
    const moved = count('moved');
    const already = count('already');
    const problems = lines.length - moved - already;
    const target = this.target(command, outcome);
    let summary = `${moved} of ${lines.length} report${lines.length === 1 ? '' : 's'} moved to ${target}.`;
    if (already > 0) {
      summary += ` ${already} already there.`;
    }
    if (problems > 0) {
      summary += ` ${problems} not moved.`;
    }
    this.summary.set(summary);
    this.lines.set(lines);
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
    const apiMessage = (outcome?.error || outcome?.message || (typeof body === 'string' ? body : '') || '').trim();
    const notFound = outcome?.notFoundReportIds?.length ?? 0;
    const conflict = outcome?.conflictReportIds?.length ?? 0;
    const written = (outcome?.movedReportIds?.length ?? 0) + (outcome?.alreadyMovedReportIds?.length ?? 0);
    // A 500 or a lost response may have written some reports.
    const unfinished = !http || http.status === 0 || http.status === 500;
    let message: string;
    if (http?.status === 500) {
      message = `${apiMessage || 'The move did not finish.'} Send it again to resume.`;
    } else if (notFound > 0 || conflict > 0) {
      const counts = [notFound > 0 ? `${notFound} not found` : '', conflict > 0 ? `${conflict} cannot be moved` : '']
        .filter(Boolean).join(', ');
      const headline = apiMessage || `Nothing was moved: ${counts}.`;
      message = outcome?.retryable
        ? `${headline}${apiMessage ? ' Nothing was moved.' : ''}`
        : `${headline} The whole batch was refused. Clear the listed reports from the selection and send again.`;
    } else if (http?.status === 400) {
      message = apiMessage || 'The request was not valid. Nothing was changed.';
    } else {
      message = apiMessage || 'The move failed. Nothing was confirmed.';
    }
    this.lines.set(notFound > 0 || conflict > 0 || written > 0 ? this.describe(command, outcome, !unfinished) : []);
    this.error.set(message);
    this.canRetry.set(outcome?.retryable === true || unfinished);
    this.focusOutcome();
    if (unfinished) {
      // The host re-GETs what it shows.
      this.refetch.emit(command.reports.map((r) => r.id));
    }
  }

  /** Move focus to the outcome so a keyboard or screen-reader user lands on it after the buttons disable. */
  private focusOutcome(): void {
    afterNextRender(() => this.outcomeRegion()?.nativeElement.focus(), { injector: this.injector });
  }
}
