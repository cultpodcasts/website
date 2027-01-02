import { HttpClient, HttpHeaders } from '@angular/common/http';
import { AfterViewInit, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, PLATFORM_ID, ViewChild, effect, inject, signal, untracked } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { Subject, firstValueFrom } from 'rxjs';
import { environment } from './../../environments/environment';
import { DiscoveryResults } from '../discovery-results.interface';
import { DiscoveryResult } from "../discovery-result.interface";
import { MatDialog } from '@angular/material/dialog';
import { DiscoverySubmitComponent } from '../discovery-submit/discovery-submit.component';
import type { FilmCandidateDto } from '@cultpodcasts/contracts';
import { DiscoveryFilmChoice } from '../discovery-film-choice.interface';
import { DiscoveryFilmQuestionComponent } from '../discovery-film-question/discovery-film-question.component';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ConfirmComponent } from '../confirm/confirm.component';
import { SubmitDiscoveryState } from '../submit-discovery-state.interface';
import { MatButtonToggleChange, MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { DiscoveryIdentityHoldsComponent } from '../discovery-identity-holds/discovery-identity-holds.component';
import { DiscoveryItemComponent } from '../discovery-item/discovery-item.component';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { SiteService } from '../site.service';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { DiscoveryAwaitingReview } from '../discovery-supervision/discovery-supervision.models';
import { DiscoverySubmissionsService } from '../discovery-supervision/discovery-submissions.service';
import { ADMIN_ROLE, canSeeSubmissions, describeSubmissionError, isSupervisorRole, SUPERVISED_CURATOR_ROLE } from '../discovery-supervision/discovery-supervision';
import { banFailureMessage, BannedChannel, matchesBannedChannel, saveResultIds } from '../discovery-ban';
import { DiscoveryBanService } from '../discovery-ban.service';
import { DiscoveryCurationSessionService } from '../discovery-curation-session.service';
import {
  armCuratorSnapAfterScroll,
  observeCuratorSnapToolbar,
  syncCuratorSnapOffset,
  toggleCuratorSnapClass
} from '../curator-snap';
import { DiscoverySubmitOutcomeState } from '../discovery-submit-outcome-state.enum';
import { discoveryStagedMessage, stagedDiscoveryIds } from '../pending-submissions.util';
import { StagedSubmissionLauncher } from '../staged-submission-launcher.service';
import { DiscoverySuggestionDraftsComponent } from '../discovery-suggestion-drafts/discovery-suggestion-drafts.component';
import { SuggestionDraftStore } from '../discovery-suggestion-drafts/suggestion-draft.store';

const likelyMatchThreshold = 0.5;
const autoHiddenThreshold = 0.05;

function sameIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const set = new Set(a);
  return b.every(id => set.has(id));
}

@Component({
  selector: 'app-discovery-api',
  imports: [
    MatProgressBarModule,
    DiscoveryItemComponent,
    DiscoveryFilmQuestionComponent,
    DiscoveryIdentityHoldsComponent,
    DiscoverySuggestionDraftsComponent,
    MatButtonToggleModule,
    MatButtonModule,
    MatBadgeModule,
    DatePipe,
    RouterLink
  ],
  templateUrl: './discovery-api.component.html',
  styleUrl: './discovery-api.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [SuggestionDraftStore]
})
export class DiscoveryApiComponent implements AfterViewInit {
  @ViewChild('curatorToolbar', { static: false }) curatorToolbar: ElementRef<HTMLElement> | undefined;

  results = signal<DiscoveryResult[] | undefined>(undefined);
  documentIds = signal<string[]>([]);
  selectedIds = signal<string[]>([]);
  /** Results whose film question the curator hid; until the page is reloaded. */
  readonly hiddenFilmQuestions = signal<ReadonlySet<string>>(new Set());
  /** "Is this a film?" answers per result, sent when the queue is saved (RPP #2058, website#941). */
  readonly filmChoices = signal<Record<string, DiscoveryFilmChoice>>({});
  /** Channels banned in this visit. A later load, including Hidden, is filtered with the same identity. */
  private readonly bannedChannels = signal<BannedChannel[]>([]);
  /** Cards on screen when their channel was removed: kept in place, faded, until the list is loaded or filtered again. */
  readonly removedInPlace = signal<ReadonlySet<string>>(new Set());
  /** Cards whose removal has not answered yet. */
  readonly removingIds = signal<ReadonlySet<string>>(new Set());
  hiddenCount = signal<number>(0);
  includeHidden = signal<boolean>(false);
  isLoading = signal<boolean>(true);
  minDate = signal<Date | undefined>(undefined);
  saveDisabled = signal<boolean>(true);
  closeDisabled = signal<boolean>(false);
  displaySave = signal<boolean>(false);
  submitted = signal<boolean>(false);
  submittedSubject: Subject<boolean> = new Subject<boolean>();
  resultsFilterSubject: Subject<string> = new Subject<string>();
  erroredSubject: Subject<string[]> = new Subject<string[]>();
  resultsFilter = signal<string>("all");
  isInError = signal<boolean>(false);
  /** Reports held for supervisor review — not curatable here. */
  awaitingReview = signal<DiscoveryAwaitingReview[]>([]);
  releasingReportId = signal<string | null>(null);

  private readonly submissions = inject(DiscoverySubmissionsService);
  private readonly banService = inject(DiscoveryBanService);
  private readonly session = inject(DiscoveryCurationSessionService);
  private readonly stagedLauncher = inject(StagedSubmissionLauncher);
  protected readonly roles = toSignal(inject(AuthServiceWrapper).roles, { initialValue: [] as string[] });
  protected readonly isAdmin = () => this.roles().includes(ADMIN_ROLE);
  protected readonly isSupervisor = () => isSupervisorRole(this.roles());
  /** `curate:supervised`: Save is held for review and may carry subject suggestions (website #822). */
  protected readonly isSupervisedCurator = () => this.roles().includes(SUPERVISED_CURATOR_ROLE);
  private readonly suggestionDrafts = inject(SuggestionDraftStore);
  /** A supervised curator's Save is held without kind decisions, so a film pick there would be lost. */
  protected readonly canAskFilms = () => environment.catalogueParentCuration.edit
    && this.roles().includes('Curator') && !this.isSupervisedCurator();
  protected readonly canSeeSubmissions = () => canSeeSubmissions(this.roles());
  protected readonly pendingDocumentCount = () => this.session.snapshot()?.pendingDocumentIds.length ?? 0;

  private destroyRef = inject(DestroyRef);
  private readonly platformId = inject(PLATFORM_ID);
  private snapOffsetObserver: ResizeObserver | undefined;
  private applyingRemoteSelection = false;
  /** Optimistic local votes not yet reflected in the session snapshot. */
  private readonly pendingVoteIds = new Set<string>();
  /** Last session `rev` applied into `selectedIds` from the snapshot effect. */
  private lastAppliedSessionRev = -1;

  constructor(
    private auth: AuthServiceWrapper,
    private http: HttpClient,
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private router: Router,
    private siteService: SiteService
  ) {
    this.destroyRef.onDestroy(() => {
      this.snapOffsetObserver?.disconnect();
      this.snapOffsetObserver = undefined;
      toggleCuratorSnapClass(false);
      this.session.disconnect();
    });
    // An answer belongs to a selected card: unselecting it (here or in a shared session) drops the answer.
    effect(() => {
      const selected = this.selectedIds();
      untracked(() => this.filmChoices.update(choices => {
        const kept = Object.entries(choices).filter(([id]) => selected.includes(id));
        return kept.length === Object.keys(choices).length ? choices : Object.fromEntries(kept);
      }));
    });
    // Optimistic UI is local authority while votes are in flight; session snapshot
    // applies only when rev advances past lastAppliedSessionRev and no pending ids.
    effect(() => {
      const snap = this.session.snapshot();
      const results = this.results();
      if (!snap || !results) {
        return;
      }
      this.clearAckedPendingVotes(snap);
      if (this.pendingVoteIds.size > 0) {
        return;
      }
      if (snap.rev <= this.lastAppliedSessionRev) {
        return;
      }
      // A removed channel's votes are still in the shared session; its cards can no longer be unticked.
      const known = new Set(results.filter(r => !this.matchesBanned(r)).map(r => r.id));
      const next = snap.selectedResultIds.filter(id => known.has(id));
      if (sameIdSet(this.selectedIds(), next)) {
        this.lastAppliedSessionRev = snap.rev;
        return;
      }
      this.applyingRemoteSelection = true;
      this.selectedIds.set(next);
      this.saveDisabled.set(next.length === 0);
      this.closeDisabled.set(next.length > 0);
      this.applyingRemoteSelection = false;
      this.lastAppliedSessionRev = snap.rev;
    });
  }

  ngOnInit() {
    this.siteService.setQuery(null);
    this.siteService.setPodcast(null);
    this.siteService.setSubject(null);

    // FakeAuth on the server cannot mint a curate token — wait for the browser.
    if (isPlatformBrowser(this.platformId)) {
      void this.session.connect();
      this.loadResults(false);
    }
  }

  ngAfterViewInit() {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    this.snapOffsetObserver = observeCuratorSnapToolbar(this.curatorToolbar?.nativeElement);
    armCuratorSnapAfterScroll(this.destroyRef, () => {
      syncCuratorSnapOffset(this.curatorToolbar?.nativeElement);
    });
  }

  loadResults(includeHidden: boolean) {
    this.removedInPlace.set(new Set());
    this.isLoading.set(true);
    this.isInError.set(false);
    this.includeHidden.set(includeHidden);

    const token = firstValueFrom(this.auth.authService.getAccessTokenSilently({
      authorizationParams: {
        audience: `https://api.cultpodcasts.com/`,
        scope: 'curate'
      }
    }));

    token.then(_token => {
      let headers: HttpHeaders = new HttpHeaders();
      headers = headers.set("Authorization", "Bearer " + _token);
      const endpoint = new URL("/discovery-curation", environment.api);
      if (includeHidden) {
        endpoint.searchParams.set("includeHidden", "true");
      }
      this.http.get<DiscoveryResults>(endpoint.toString(), { headers: headers })
        .subscribe({
          next: resp => {
            this.isInError.set(false);
            this.results.set(resp.results.map(x => this.normalizeResult(x)));
            this.dropBannedSelections();
            this.documentIds.set(resp.ids);
            this.hiddenCount.set(resp.hiddenCount ?? 0);
            this.awaitingReview.set(resp.awaitingReview ?? []);
            const dates = resp.results.map(x => x.released).filter(x => x.getTime).map(x => x.getTime());
            if (dates.length > 0) {
              this.minDate.set(new Date(Math.min(...dates)));
            }
            this.isLoading.set(false);
            this.displaySave.set(this.hasQueueItems());
            this.resultsFilterSubject.next(this.resultsFilter());
            void this.session.syncDocuments(resp.ids);
          },
          error: () => {
            this.isLoading.set(false);
            this.isInError.set(true);
          }
        });
    }).catch(() => {
      this.isLoading.set(false);
      this.isInError.set(true);
    });
  }

  includePendingDocuments() {
    void this.session.includePending('all').then(ok => {
      if (ok) {
        this.loadResults(this.includeHidden());
        return;
      }
      this.snackBar.open('Could not include newer reports. Try again.', 'Ok', { duration: 10000 });
    });
  }

  visibleResults(): DiscoveryResult[] {
    return this.results()?.filter(x => !x.autoHidden && !this.matchesBanned(x)) ?? [];
  }

  hiddenResults(): DiscoveryResult[] {
    return this.results()?.filter(x => x.autoHidden && !this.matchesBanned(x)) ?? [];
  }

  /** The cards of the current view, with those just removed from it still in their places. */
  cards(): DiscoveryResult[] {
    const shown = new Set(this.displayedResults().map(x => x.id));
    const removed = this.removedInPlace();
    return this.results()?.filter(x => shown.has(x.id) || removed.has(x.id)) ?? [];
  }

  displayedResults(): DiscoveryResult[] {
    switch (this.resultsFilter()) {
      case 'hidden':
        return this.hiddenResults();
      case 'selected':
        return (this.results() ?? []).filter(x => this.selectedIds().includes(x.id) && !this.matchesBanned(x));
      default:
        return this.visibleResults();
    }
  }

  hasQueueItems(): boolean {
    return this.visibleResults().length > 0 || this.hiddenCount() > 0;
  }

  async close() {
    if (this.selectedIds().length > 0) {
      return;
    }
    const hiddenNote = this.hiddenCount() > 0
      ? ` ${this.hiddenCount()} auto-hidden item(s) will also be rejected.`
      : '';
    const unadded = this.unaddedSuggestionWarning();
    const unaddedNote = unadded ? ` ${unadded}.` : '';
    let dialogRef = this.dialog.open(ConfirmComponent, {
      data: {
        question: `Are you sure you want to close without accepting any episodes? All ${this.visibleResults().length} visible result(s) will be rejected.${hiddenNote}${unaddedNote}`,
        title: 'Confirm Close'
      },
      disableClose: true,
      autoFocus: true
    });
    dialogRef.afterClosed().subscribe(async result => {
      if (result.result === true) {
        await this.save();
      }
    });
  }

  private async confirmSubmit(): Promise<boolean> {
    const unselectedVisible = this.visibleResults().filter(x => !this.selectedIds().includes(x.id)).length;
    const unreviewedHidden = this.includeHidden()
      ? this.results()?.filter(x => x.autoHidden && !this.selectedIds().includes(x.id)).length ?? 0
      : this.hiddenCount();

    const parts: string[] = [];
    if (unselectedVisible > 0) {
      parts.push(`${unselectedVisible} unselected visible result(s) will be rejected`);
    }
    if (unreviewedHidden > 0) {
      parts.push(`${unreviewedHidden} unreviewed auto-hidden result(s) will be rejected`);
    }
    const pendingDocs = this.pendingDocumentCount();
    if (pendingDocs > 0) {
      parts.push(`${pendingDocs} newer report(s) will be left for later`);
    }
    const unadded = this.unaddedSuggestionWarning();
    if (unadded) {
      parts.push(unadded);
    }
    // Skip only when there is nothing to warn about — including pending newer reports
    // when every visible item is already selected.
    if (parts.length === 0) {
      return true;
    }

    const dialogRef = this.dialog.open(ConfirmComponent, {
      data: {
        question: `${parts.join(' and ')}. Continue?`,
        title: 'Confirm Submit'
      },
      disableClose: true,
      autoFocus: true
    });
    const result = await firstValueFrom(dialogRef.afterClosed());
    return result?.result === true;
  }

  async save() {
    if (this.selectedIds().length > 0 && !(await this.confirmSubmit())) {
      return;
    }

    this.saveDisabled.set(true);
    this.closeDisabled.set(true);
    this.submittedSubject.next(true);

    const submittedResultIds = this.acceptedResultIds();
    const subjectSuggestions = this.isSupervisedCurator()
      ? this.suggestionDrafts.payload(this.suggestibleResultIds())
      : [];
    const choices = Object.entries(this.filmChoices());
    const filmIds = Object.fromEntries(choices.flatMap(([id, choice]) => choice.keepAsPodcast ? [] : [[id, choice.id]]));
    const keptIds = choices.filter(([, choice]) => choice.keepAsPodcast).map(([id]) => id);
    const dialog = this.dialog
      .open<DiscoverySubmitComponent, any, SubmitDiscoveryState>(DiscoverySubmitComponent, { disableClose: true, autoFocus: true });
    dialog
      .afterClosed()
      .subscribe(async result => {
        if (result?.heldSubmissionId !== undefined) {
          const submissionId = result.heldSubmissionId;
          const ref = this.snackBar.open("Submitted for review. A supervisor will check it before anything is added.", submissionId ? "View" : "Ok", { duration: 10000 });
          if (submissionId) {
            ref.onAction().subscribe(() => this.router.navigate(["/discovery-submissions", submissionId]));
          }
          this.displaySave.set(false);
          this.submitted.set(true);
          this.suggestionDrafts.clear();
          this.submittedSubject.next(true);
          this.selectedIds.set([]);
          this.loadResults(false);
          return;
        }
        if (result?.reconciledOutcomes?.length) {
          const outcomes = result.reconciledOutcomes;
          const accepted = outcomes.filter(x =>
            x.state === DiscoverySubmitOutcomeState.Accepted).length;
          const pending = outcomes.filter(x =>
            x.state === DiscoverySubmitOutcomeState.Pending
            || x.state === DiscoverySubmitOutcomeState.Unknown).length;
          const rejected = outcomes.filter(x =>
            x.state === DiscoverySubmitOutcomeState.Rejected).length;
          const acceptErrors = outcomes.filter(x =>
            x.state === DiscoverySubmitOutcomeState.AcceptError).length;
          // Incomplete = any non-Accepted stamp (Pending/Unknown/Rejected/AcceptError).
          const incomplete = outcomes.filter(x =>
            x.state !== DiscoverySubmitOutcomeState.Accepted).length;
          const parts: string[] = [];
          if (accepted > 0) {
            parts.push(`${accepted} submitted`);
          }
          if (pending > 0) {
            parts.push(`${pending} still pending`);
          }
          if (rejected > 0) {
            parts.push(`${rejected} rejected`);
          }
          if (acceptErrors > 0) {
            parts.push(`${acceptErrors} failed`);
          }
          const msg = parts.length > 0
            ? `Save response lost — ${parts.join(', ')}`
            : (result.errorMessage ?? 'Save response lost; check items below.');
          const review = (result.episodeIds?.length ?? 0) > 0;
          const ref = this.snackBar.open(msg, review ? 'Review' : 'Ok', { duration: 15000 });
          if (review) {
            ref.onAction().subscribe(() => {
              this.router.navigate(['/episodes', JSON.stringify(result.episodeIds)]);
            });
          }
          // Full success only when every stamped id is Accepted — keep Save otherwise.
          if (accepted > 0 && incomplete === 0) {
            this.displaySave.set(false);
            this.submitted.set(true);
            this.suggestionDrafts.clear();
            this.submittedSubject.next(true);
            this.selectedIds.set([]);
            void this.session.clearVotes(
              outcomes
                .filter(x => x.state === DiscoverySubmitOutcomeState.Accepted)
                .map(x => x.discoveryItemId));
            this.loadResults(false);
            return;
          }
          this.submitted.set(false);
          this.submittedSubject.next(false);
          this.closeDisabled.set(this.selectedIds().length > 0);
          this.saveDisabled.set(this.selectedIds().length === 0);
          this.loadResults(false);
          return;
        }
        if (result?.endpointError && result.errorMessage) {
          this.snackBar.open(result.errorMessage, "Ok", { duration: 15000 });
        }
        if (result && !result.endpointError && !result.allErrored) {
          let snackBarMessage = "Discovery Sent!"
          let snackBarDuration = 10000;
          if (result.hasErrors) {
            snackBarMessage = "Discovery Sent! Errors Occured."
            snackBarDuration = 10000;
            this.resultsFilter.set("errored");
            this.erroredSubject.next(result.erroredItems);
            this.resultsFilterSubject.next(this.resultsFilter());
          }
          const results = result.episodeIds?.length ?? 0;
          const review: boolean = !result.hasErrors && results > 0;
          // With submitStaging on a result can become a staged item (message Staged): link it to Resume (#757).
          const stagedIds = result.stagedSubmissionIds ?? [];
          if (stagedIds.length > 0) {
            const staged = discoveryStagedMessage(stagedIds.length);
            if (review) {
              snackBarMessage = `${snackBarMessage} ${stagedIds.length} staged for review.`;
            } else {
              snackBarMessage = result.hasErrors ? `${snackBarMessage} ${stagedIds.length} staged for review.` : staged.message;
            }
          }
          const stagedAction = stagedIds.length > 0 && !review
            ? discoveryStagedMessage(stagedIds.length).action
            : null;
          let snackBarRef = this.snackBar.open(snackBarMessage, review ? "Review" : (stagedAction ?? "Ok"), { duration: snackBarDuration });
          if (review) {
            snackBarRef.onAction().subscribe(() => {
              const episodeIds = JSON.stringify(result.episodeIds);
              this.router.navigate(["/episodes", episodeIds])
            });
          } else if (stagedAction === 'Resume') {
            snackBarRef.onAction().subscribe(() => void this.stagedLauncher.open(stagedIds[0]));
          } else if (stagedAction === 'Pending') {
            snackBarRef.onAction().subscribe(() => void this.router.navigate(['/pending']));
          }
          this.displaySave.set(false);
          this.submitted.set(true);
          this.suggestionDrafts.clear();
          this.submittedSubject.next(this.submitted());
          void this.session.clearVotes(submittedResultIds);
          this.selectedIds.set([]);
          this.loadResults(false);
        } else {
          this.submitted.set(false);
          this.submittedSubject.next(this.submitted());
          this.closeDisabled.set(this.selectedIds().length > 0);
          this.saveDisabled.set(this.selectedIds().length === 0);
        }
      });
    await dialog.componentInstance.submit({
      documentIds: this.documentIds(),
      resultIds: submittedResultIds,
      ...(Object.keys(filmIds).length > 0 ? { filmIds } : {}),
      ...(keptIds.length > 0 ? { keptIds } : {}),
      ...(subjectSuggestions.length ? { subjectSuggestions } : {})
    });
  }

  /** Fades the removed channel's cards where they are. Loading the page again would lose the scroll position. */
  async removePodcast(result: DiscoveryResult): Promise<void> {
    this.removingIds.update(ids => new Set(ids).add(result.id));
    try {
      const read = await this.banService.ban(result.id, this.includeHidden());
      const refreshed = read.discovery.results.map(item => this.normalizeResult(item));
      const banned: BannedChannel = {
        resultId: result.id,
        podcastId: read.podcast.id,
        showName: result.showName,
        youTubeChannelId: read.podcast.youTubeChannelId ?? result.youTubeChannelId,
        spotifyId: read.podcast.spotifyId ?? result.spotifyId,
        appleId: read.podcast.appleId ?? result.appleId
      };
      const onScreen = this.cards().map(item => item.id);
      this.bannedChannels.update(channels => [...channels, banned]);
      this.results.update(current => this.mergeInPlace(current ?? [], refreshed));
      const removed = (this.results() ?? []).filter(item => onScreen.includes(item.id) && this.matchesBanned(item));
      this.removedInPlace.update(ids => new Set([...ids, ...removed.map(item => item.id)]));
      this.dropBannedSelections();
      this.documentIds.set(read.discovery.ids);
      this.hiddenCount.set(read.discovery.hiddenCount ?? 0);
      this.displaySave.set(this.hasQueueItems());
      this.saveDisabled.set(this.selectedIds().length === 0);
      this.closeDisabled.set(this.selectedIds().length > 0);
      this.snackBar.open(`${read.podcast.name ?? result.showName ?? 'Podcast'} removed`, 'Ok', { duration: 5000 });
    } catch (e) {
      this.snackBar.open(banFailureMessage(e), 'Ok', { duration: 10000 });
    } finally {
      this.removingIds.update(ids => new Set([...ids].filter(id => id !== result.id)));
    }
  }

  /**
   * The re-read list laid over the one on screen: cards keep their order, newly arrived ones go last, and a removed
   * card stays even when the server no longer lists it.
   */
  private mergeInPlace(current: DiscoveryResult[], refreshed: DiscoveryResult[]): DiscoveryResult[] {
    const fresh = new Map(refreshed.map(item => [item.id, item]));
    const known = new Set(current.map(item => item.id));
    const kept = current.flatMap(item => {
      const next = fresh.get(item.id);
      if (next) {
        return [next];
      }
      return this.matchesBanned(item) || this.removingIds().has(item.id) ? [item] : [];
    });
    return [...kept, ...refreshed.filter(item => !known.has(item.id))];
  }

  acceptedResultIds(): string[] {
    return saveResultIds(this.results() ?? [], this.selectedIds(), this.bannedChannels());
  }

  private suggestibleResultIds(): string[] {
    return (this.results() ?? []).filter(x => !this.matchesBanned(x)).map(x => x.id);
  }

  private unaddedSuggestionWarning(): string {
    const count = this.isSupervisedCurator() ? this.suggestionDrafts.unaddedCount(this.suggestibleResultIds()) : 0;
    return count > 0 ? `${count} typed subject suggestion(s) not added will not be sent` : '';
  }

  private matchesBanned(result: DiscoveryResult): boolean {
    return matchesBannedChannel(result, this.bannedChannels());
  }

  private dropBannedSelections(): void {
    const results = this.results() ?? [];
    this.selectedIds.update(ids => ids.filter(id => {
      const result = results.find(item => item.id === id);
      if (!result || !this.matchesBanned(result)) {
        return true;
      }
      // A vote still in flight for it would never be acknowledged, and would hold off every later snapshot.
      this.pendingVoteIds.delete(id);
      return false;
    }));
  }

  hideFilmQuestion(resultId: string) {
    this.hiddenFilmQuestions.update(ids => new Set(ids).add(resultId));
  }

  /** "Add to this film": selects the card, so Save submits it with that film. Nothing is written yet. */
  chooseFilm(resultId: string, film: FilmCandidateDto) {
    const wasSelected = this.selectForAnswer(resultId);
    this.filmChoices.update(choices => ({ ...choices, [resultId]: { id: film.id, name: film.name, wasSelected } }));
  }

  /** "Keep as podcast": selects the card, so Save submits it with that answer. Nothing is written yet. */
  keepAsPodcast(resultId: string) {
    const wasSelected = this.selectForAnswer(resultId);
    this.filmChoices.update(choices => ({ ...choices, [resultId]: { keepAsPodcast: true, wasSelected } }));
  }

  /** Selects the card being answered about; returns whether it already was. */
  private selectForAnswer(resultId: string): boolean {
    const wasSelected = this.selectedIds().includes(resultId);
    if (!wasSelected) {
      this.handleEvent({ id: resultId, selected: true });
    }
    return wasSelected;
  }

  undoFilm(resultId: string) {
    const choice = this.filmChoices()[resultId];
    this.filmChoices.update(({ [resultId]: _dropped, ...rest }) => rest);
    if (choice && !choice.wasSelected) {
      this.handleEvent({ id: resultId, selected: false });
    }
  }

  handleEvent($event: { id: string; selected: boolean; }) {
    if ($event.selected) {
      this.selectedIds.update(ids => ids.includes($event.id) ? ids : [...ids, $event.id]);
    } else {
      this.selectedIds.update(ids => ids.filter(x => x !== $event.id));
    }
    this.closeDisabled.set(this.selectedIds().length > 0);
    this.saveDisabled.set(this.selectedIds().length === 0);
    if (!this.applyingRemoteSelection) {
      this.pendingVoteIds.add($event.id);
      void this.session.setVote($event.id, $event.selected);
    }
  }

  selectLikelyMatches() {
    const likelyIds = this.visibleResults()
      .filter(x => x.acceptProbability != null && x.acceptProbability >= likelyMatchThreshold)
      .map(x => x.id);
    this.selectedIds.update(ids => [...new Set([...ids, ...likelyIds])]);
    this.closeDisabled.set(this.selectedIds().length > 0);
    this.saveDisabled.set(this.selectedIds().length === 0);
    this.submittedSubject.next(false);
    for (const id of likelyIds) {
      this.pendingVoteIds.add(id);
      void this.session.setVote(id, true);
    }
  }

  /** Drop pending markers once the session snapshot agrees with local selection. */
  private clearAckedPendingVotes(snap: { selectedResultIds: string[] }): void {
    if (this.pendingVoteIds.size === 0) {
      return;
    }
    const remote = new Set(snap.selectedResultIds);
    const local = new Set(this.selectedIds());
    for (const id of [...this.pendingVoteIds]) {
      if (remote.has(id) === local.has(id)) {
        this.pendingVoteIds.delete(id);
      }
    }
  }

  private normalizeResult(result: DiscoveryResult): DiscoveryResult {
    const acceptProbability = result.acceptProbability ?? null;
    const autoHidden = result.autoHidden
      ?? (acceptProbability !== null && acceptProbability < autoHiddenThreshold);
    return { ...result, acceptProbability, autoHidden };
  }

  resultsFilterChange($event: MatButtonToggleChange) {
    const nextFilter = $event.value;
    this.removedInPlace.set(new Set());
    if (nextFilter === 'hidden' && !this.includeHidden()) {
      this.resultsFilter.set(nextFilter);
      this.loadResults(true);
      this.scrollListOriginIntoView();
      return;
    }
    this.resultsFilter.set(nextFilter);
    this.resultsFilterSubject.next(this.resultsFilter());
    this.scrollListOriginIntoView();
  }

  /** All / Selected / Hidden swaps the list under a sticky toolbar — reset scroll so the progress bar and filters stay in view. */
  private scrollListOriginIntoView() {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    queueMicrotask(() => {
      const origin = document.getElementById('progresswrapper')
        ?? this.curatorToolbar?.nativeElement
        ?? document.getElementById('results');
      origin?.scrollIntoView({ block: 'start', behavior: 'auto' });
    });
  }

  /** Admin: free a report held with no live submission behind it. */
  releaseAwaitingReport(report: DiscoveryAwaitingReview) {
    const dialogRef = this.dialog.open(ConfirmComponent, {
      data: {
        question: `Release this held report back to Unprocessed? Use only when no submission is holding it. Nothing will be ingested.`,
        title: 'Release held report'
      },
      disableClose: true,
      autoFocus: true
    });
    dialogRef.afterClosed().subscribe(result => {
      if (result?.result !== true) {
        return;
      }
      this.releasingReportId.set(report.id);
      this.submissions.releaseReport(report.id, 'Released from discovery page by admin').subscribe({
        next: resp => {
          this.releasingReportId.set(null);
          if (resp.status === 'Released') {
            this.snackBar.open('Report released', 'Ok', { duration: 5000 });
            this.loadResults(this.includeHidden());
          } else {
            this.snackBar.open(resp.message ?? `Not released: ${resp.status}`, 'Ok', { duration: 10000 });
          }
        },
        error: e => {
          this.releasingReportId.set(null);
          const body = (e as { error?: { status?: string; submissionIds?: string[] } }).error;
          const live = body?.submissionIds?.length
            ? ` It is still held by ${body.submissionIds.length} live submission(s); release the submission from the review page instead.`
            : '';
          this.snackBar.open(describeSubmissionError(e) + live, 'Ok', { duration: 15000 });
        }
      });
    });
  }

  showHiddenReview() {
    this.resultsFilterChange({ value: 'hidden' } as MatButtonToggleChange);
  }
}
