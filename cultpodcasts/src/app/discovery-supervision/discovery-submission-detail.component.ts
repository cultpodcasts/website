import { ChangeDetectionStrategy, Component, DestroyRef, InjectionToken, OnInit, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { bindTabBusy } from '../bind-tab-busy';
import { DatePipe, isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { BehaviorSubject, Observable, firstValueFrom, of } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { DiscoveryItemComponent } from '../discovery-item/discovery-item.component';
import { DiscoverySubmitterNotesComponent } from './discovery-submitter-notes.component';
import { DiscoveryResult } from '../discovery-result.interface';
import {
  DiscoverySubmissionCreateDecisions,
  DiscoverySubmissionsService
} from './discovery-submissions.service';
import { DiscoverySubmissionDetail, DiscoverySubmissionItemOutcome, DiscoverySubmissionStatus } from './discovery-supervision.models';
import { MatDialog } from '@angular/material/dialog';
import { MatSelectModule } from '@angular/material/select';
import { MatExpansionModule } from '@angular/material/expansion';
import { EpisodesApiComponent } from '../episodes-api/episodes-api.component';
import { ConfirmComponent } from '../confirm/confirm.component';
import { DiscoveryBanService } from '../discovery-ban.service';
import {
  promptAmbiguousIdentities,
  promptDiscoveryKinds,
  promptUnsupportedLanguages
} from '../submit-language-identity-prompts';
import {
  PickState,
  ADMIN_ROLE,
  APPLY_POLL_BUDGET_MS,
  appliedOutputs,
  applyIsSlow,
  applyPollDelayMs,
  isApplyTransportError,
  CURATOR_ROLE,
  canEditReview,
  ADMIN_SETTABLE_STATUSES,
  historyText,
  inProgressLabel,
  canRelease,
  canRetry,
  commentsToMap,
  describePodcastRemovalError,
  describeSubmissionError,
  describeSuggestionRemovalError,
  failedOutcomes,
  succeededEpisodeIds,
  subjectLabel,
  itemChip,
  episodesReviewRoute,
  initialFinalIds,
  mapToComments,
  outcomeFor,
  pickDiff,
  pickState,
  pickStateLabels,
  removedPodcasts,
  showsRemovedPodcast,
  submissionStatusLabel
} from './discovery-supervision';

/** Waits between status reads while a queued apply runs; tests replace it. */
export const DISCOVERY_APPLY_POLL_WAIT = new InjectionToken<(ms: number) => Promise<void>>('DISCOVERY_APPLY_POLL_WAIT', {
  providedIn: 'root',
  factory: () => (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
});

export interface ReviewRow {
  reportId: string;
  result: DiscoveryResult;
  pick: PickState;
  outcome: DiscoverySubmissionItemOutcome | undefined;
  chip: ReturnType<typeof itemChip>;
}

/** The fields a saved review changes, in a comparable form. */
function reviewKey(d: DiscoverySubmissionDetail): string {
  return JSON.stringify([
    initialFinalIds(d).sort(),
    d.reportComment ?? '',
    Object.entries(commentsToMap(d.itemComments)).sort(([a], [b]) => a.localeCompare(b))
  ]);
}

/**
 * One supervised discovery submission. Supervisors (canReview) rework the accepted
 * set, comment per item / per report, save, apply, retry failures or release.
 * Submitters see the same page read-only with the supervisor's comments and outcomes.
 */
@Component({
  selector: 'app-discovery-submission-detail',
  imports: [
    EpisodesApiComponent,
    MatExpansionModule,
    DatePipe, RouterLink, MatButtonModule, MatButtonToggleModule, MatCheckboxModule,
    MatFormFieldModule, MatIconModule, MatInputModule, MatSelectModule, MatProgressBarModule, DiscoveryItemComponent, DiscoverySubmitterNotesComponent
  ],
  templateUrl: './discovery-submission-detail.component.html',
  styleUrl: './discovery-supervision.sass',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { ngSkipHydration: 'true' }
})
export class DiscoverySubmissionDetailComponent implements OnInit {
  private readonly service = inject(DiscoverySubmissionsService);
  private readonly banService = inject(DiscoveryBanService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly wait = inject(DISCOVERY_APPLY_POLL_WAIT);
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => { this.destroyed = true; });
    bindTabBusy(this.tabIndeterminate);
  }

  protected readonly isLoading = signal(true);
  /** Reading the submission every few seconds while a queued apply / retry runs (RPP #1415). */
  protected readonly polling = signal(false);
  /** Polling stopped after {@link APPLY_POLL_BUDGET_MS}; the work carries on server-side. */
  protected readonly pollGaveUp = signal(false);
  private readonly now = signal(Date.now());
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly detail = signal<DiscoverySubmissionDetail | null>(null);
  /** Supervisor's working accepted set. */
  protected readonly finalIds = signal<string[]>([]);
  protected readonly reportComment = signal('');
  protected readonly itemComments = signal<Record<string, string>>({});
  protected readonly dirty = signal(false);
  /** Supervisors mostly deselect the submitter's picks, so open on those; All results is for adding misses. */
  protected readonly filter = signal<'all' | 'picked'>('picked');
  protected readonly reportCommentOpen = signal(false);
  private readonly openCommentIds = signal<string[]>([]);
  protected readonly releaseReason = signal('');
  protected readonly abandonIds = signal<string[]>([]);
  protected readonly removingSuggestionIds = signal<string[]>([]);

  protected readonly statusLabel = submissionStatusLabel;
  protected readonly pickLabels = pickStateLabels;
  /** Locks discovery-item selection when the page is read-only. */
  protected readonly lockedEvent: Observable<boolean> = of(true);
  protected readonly unlockedEvent = new BehaviorSubject<boolean>(false);

  private readonly auth = inject(AuthServiceWrapper);
  private readonly roles = toSignal(this.auth.roles, { initialValue: [] as string[] });
  /** 'you' / 'Google user …1962' style label; full subject goes in a title tooltip. */
  protected readonly who = (subject: string | null | undefined) => subjectLabel(subject, this.auth.userSubject?.() ?? null);
  /** Episode name for a result id (retry list), falling back to the id. */
  protected readonly resultName = (resultId: string) =>
    this.detail()?.reports.flatMap(r => r.results).find(r => r.id === resultId)?.episodeName ?? resultId;
  protected readonly inProgressLabel = inProgressLabel;
  protected readonly applying = computed(() => this.detail()?.status === 'Applying');
  /** Indeterminate progress bars on this page — drives the shared tab favicon cue (#730). */
  private readonly tabIndeterminate = computed(() =>
    this.isLoading() || this.busy() || this.polling() || this.applying());
  protected readonly isAdmin = computed(() => this.roles().includes(ADMIN_ROLE));
  /** /episodes/:ids is Curator-only, so Review links/actions are offered only to Curators. */
  protected readonly isCurator = computed(() => this.roles().includes(CURATOR_ROLE));
  protected readonly settableStatuses = ADMIN_SETTABLE_STATUSES;
  protected readonly historyText = historyText;
  protected readonly newStatus = signal<DiscoverySubmissionStatus | ''>('');
  protected readonly stateReason = signal('');
  protected readonly editable = computed(() => {
    const d = this.detail();
    return !!d && canEditReview(d);
  });
  protected readonly retryable = computed(() => {
    const d = this.detail();
    return !!d && canRetry(d);
  });
  protected readonly releasable = computed(() => {
    const d = this.detail();
    return !!d && canRelease(d);
  });
  protected readonly diff = computed(() => {
    const d = this.detail();
    return d ? pickDiff(d.submitterAcceptedResultIds, this.finalIds()) : { added: [], removed: [] };
  });
  /** Episodes ingested by this submission; drives the persistent Review link. */
  protected readonly ingestedEpisodeIds = computed(() => {
    const d = this.detail();
    return d && (d.status === 'Applied' || d.status === 'PartiallyApplied') ? succeededEpisodeIds(d.itemOutcomes) : [];
  });
  protected readonly ingestedEpisodesRoute = computed(() => episodesReviewRoute(this.ingestedEpisodeIds()));
  protected readonly failed = computed(() => failedOutcomes(this.detail()?.itemOutcomes));
  protected readonly slow = computed(() => {
    const d = this.detail();
    return !!d && applyIsSlow(d, this.now());
  });
  /** Episodes this submission created or matched, listed with edit links as an optional visual check. */
  protected readonly outputs = computed(() => {
    const d = this.detail();
    return d && d.status !== 'Applying' ? appliedOutputs(d.itemOutcomes) : [];
  });
  /** Change state is for a run that is really stuck, so it is hidden while a healthy apply is running. */
  protected readonly stateChangeOffered = computed(() => this.isAdmin() && (!this.applying() || this.slow()));
  protected readonly episodeRoute = (episodeId: string) => episodesReviewRoute([episodeId]);

  private readonly allRows = computed<(ReviewRow & { inPicked: boolean })[]>(() => {
    const d = this.detail();
    if (!d) {
      return [];
    }
    const finalIds = this.finalIds();
    const comments = this.itemComments();
    const rows: (ReviewRow & { inPicked: boolean })[] = [];
    for (const report of d.reports) {
      for (const result of report.results) {
        const pick = pickState(result.id, d.submitterAcceptedResultIds, finalIds);
        const outcome = outcomeFor(d.itemOutcomes, result.id);
        const inPicked = pick !== 'none' || !!comments[result.id] || !!outcome;
        rows.push({ reportId: report.id, result: this.normalize(result), pick, outcome, chip: itemChip(pick, outcome), inPicked });
      }
    }
    return rows;
  });
  protected readonly rows = computed<ReviewRow[]>(() =>
    this.filter() === 'picked' ? this.allRows().filter(r => r.inPicked) : this.allRows());
  protected readonly pickedCount = computed(() => this.allRows().filter(r => r.inPicked).length);
  protected readonly totalCount = computed(() => this.allRows().length);

  protected commentOpen(resultId: string): boolean {
    return this.openCommentIds().includes(resultId) || !!this.itemComments()[resultId];
  }

  openComment(resultId: string): void {
    this.openCommentIds.update(ids => ids.includes(resultId) ? ids : [...ids, resultId]);
  }

  ngOnInit(): void {
    if (isPlatformBrowser(this.platformId)) {
      void this.load();
    }
  }

  private id(): string {
    return this.route.snapshot.paramMap.get('id') ?? '';
  }

  async load(): Promise<void> {
    this.isLoading.set(true);
    this.error.set(null);
    try {
      const d = await firstValueFrom(this.service.get(this.id()));
      this.show(d);
      this.watchApplying();
    } catch (e) {
      this.error.set(describeSubmissionError(e));
    } finally {
      this.isLoading.set(false);
    }
  }

  /** Binds a freshly read submission (resets the working set and comments from it). */
  private show(d: DiscoverySubmissionDetail): void {
    this.now.set(Date.now());
    this.detail.set(d);
    this.finalIds.set(initialFinalIds(d));
    this.reportComment.set(d.reportComment ?? '');
    const comments = commentsToMap(d.itemComments);
    this.itemComments.set(comments);
    // Sticky for the session: seed open flags from loaded text so clearing never unmounts the field.
    this.reportCommentOpen.set(!!(d.reportComment?.trim()));
    this.openCommentIds.set(
      Object.entries(comments).filter(([, text]) => !!text.trim()).map(([id]) => id));
    this.abandonIds.set([]);
    this.dirty.set(false);
  }

  /** While the submission is Applying, poll it until the queued worker finishes (one poll at a time). */
  private watchApplying(): void {
    if (this.detail()?.status !== 'Applying' || this.polling() || this.destroyed || !isPlatformBrowser(this.platformId)) {
      return;
    }
    void this.pollUntilFinished();
  }

  private async pollUntilFinished(): Promise<void> {
    this.polling.set(true);
    this.pollGaveUp.set(false);
    const started = Date.now();
    try {
      for (let attempt = 0; !this.destroyed; attempt++) {
        if (Date.now() - started > APPLY_POLL_BUDGET_MS) {
          this.pollGaveUp.set(true);
          return;
        }
        await this.wait(applyPollDelayMs(attempt));
        if (this.destroyed) {
          return;
        }
        let d: DiscoverySubmissionDetail;
        try {
          d = await firstValueFrom(this.service.get(this.id()));
        } catch {
          // A dropped read is not a failed apply: keep checking.
          continue;
        }
        this.now.set(Date.now());
        if (d.status === 'Applying') {
          this.detail.set(d);
          continue;
        }
        this.show(d);
        this.error.set(null);
        this.notifyFinished(d);
        return;
      }
    } finally {
      this.polling.set(false);
    }
  }

  /** Outcome snackbar once a queued apply / retry has finished. */
  private notifyFinished(d: DiscoverySubmissionDetail): void {
    const failedCount = failedOutcomes(d.itemOutcomes).length;
    const label = d.status === 'Applied'
      ? 'Applied'
      : `${submissionStatusLabel(d.status)}${failedCount ? `: ${failedCount} item(s) failed` : ''}`;
    this.notifyWithReview(label, d.itemOutcomes);
  }

  /** 202: the ingest is queued; the page polls (started by the reload in run()). */
  private notifyQueued(): void {
    this.snackBar.open('Applying in the background. It is saved, so you can leave this page and come back.', 'Ok', { duration: 8000 });
  }

  toggle(event: { id: string; selected: boolean }): void {
    if (!this.editable()) {
      return;
    }
    this.finalIds.update(ids => event.selected
      ? (ids.includes(event.id) ? ids : [...ids, event.id])
      : ids.filter(x => x !== event.id));
    this.dirty.set(true);
  }

  setItemComment(resultId: string, value: string): void {
    this.itemComments.update(m => ({ ...m, [resultId]: value }));
    this.dirty.set(true);
  }

  setReportComment(value: string): void {
    this.reportComment.set(value);
    this.dirty.set(true);
  }

  resetToSubmitter(): void {
    const d = this.detail();
    if (d) {
      this.finalIds.set([...d.submitterAcceptedResultIds]);
      this.dirty.set(true);
    }
  }

  toggleAbandon(resultId: string, checked: boolean): void {
    this.abandonIds.update(ids => checked ? [...new Set([...ids, resultId])] : ids.filter(x => x !== resultId));
  }

  /** PUT review; returns the new etag, also kept on `detail` with what was saved in case no re-read follows. */
  private async saveReviewInternal(d: DiscoverySubmissionDetail): Promise<string> {
    const saved = {
      reportComment: this.reportComment().trim(),
      itemComments: mapToComments(this.itemComments()),
      acceptedResultIds: this.finalIds()
    };
    const resp = await firstValueFrom(this.service.saveReview(d.id, { etag: d.etag, ...saved }));
    const etag = resp.etag ?? d.etag;
    this.detail.update(x => x && {
      ...x,
      etag,
      supervisorAcceptedResultIds: saved.acceptedResultIds,
      reportComment: saved.reportComment,
      itemComments: saved.itemComments
    });
    this.dirty.set(false);
    return etag;
  }

  /**
   * Remove one advisory subject suggestion (command, empty 202), then re-GET and rebind. With no unsaved edits the
   * whole read model is bound; with unsaved picks or comments they are kept, and if someone else has saved a review
   * the old etag is kept too, so saving over it answers a conflict.
   */
  async removeSuggestion(_resultId: string, suggestionId: string): Promise<void> {
    const d = this.detail();
    if (!d || !this.editable() || this.removingSuggestionIds().includes(suggestionId)) return;
    this.error.set(null);
    this.removingSuggestionIds.update(ids => [...ids, suggestionId]);
    let message: string | null = null;
    try {
      await firstValueFrom(this.service.removeSubjectSuggestion(d.id, suggestionId));
    } catch (e) {
      message = describeSuggestionRemovalError(e);
    }
    try {
      const fresh = await firstValueFrom(this.service.get(d.id));
      const conflict = this.rebind(d, fresh);
      message ??= conflict;
    } catch (e) {
      message ??= describeSubmissionError(e);
    } finally {
      this.removingSuggestionIds.update(ids => ids.filter(id => id !== suggestionId));
    }
    if (message) {
      this.error.set(message);
    }
  }

  /**
   * Binds a re-read submission without losing unsaved edits. If someone else has saved a review meanwhile the old
   * etag is kept, so saving over it answers a conflict; the returned text says so.
   */
  private rebind(before: DiscoverySubmissionDetail, fresh: DiscoverySubmissionDetail): string | null {
    const shown = this.detail() ?? before;
    if (!this.dirty()) {
      this.show(fresh);
      this.watchApplying();
    } else if (reviewKey(shown) === reviewKey(fresh)) {
      this.detail.set(fresh);
    } else {
      this.detail.set({
        ...fresh,
        etag: shown.etag,
        supervisorAcceptedResultIds: shown.supervisorAcceptedResultIds,
        reportComment: shown.reportComment,
        itemComments: shown.itemComments
      });
      return 'Someone else saved this review. Your changes are still on screen but not saved: reload the page to see theirs.';
    }
    return null;
  }

  /**
   * "Remove podcast" on a card (command, empty 202): re-GET the submission, untick every card of the removed
   * podcast and keep that with the usual review save.
   */
  async removePodcast(card: DiscoveryResult): Promise<void> {
    const d = this.detail();
    if (!d || !this.editable()) return;
    if (this.busy()) {
      this.snackBar.open('Still saving. Try removing the podcast again in a moment.', 'Ok', { duration: 5000 });
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      try {
        await this.banService.send(card.id);
      } catch (e) {
        this.error.set(describePodcastRemovalError(e));
        this.snackBar.open(describePodcastRemovalError(e), 'Ok', { duration: 10000 });
        return;
      }
      await this.untickRemoved(d, card);
    } finally {
      this.busy.set(false);
    }
  }

  private async untickRemoved(d: DiscoverySubmissionDetail, card: DiscoveryResult): Promise<void> {
    let fresh: DiscoverySubmissionDetail;
    try {
      fresh = await firstValueFrom(this.service.get(d.id));
    } catch (e) {
      this.untickUnread(card, e);
      return;
    }
    const conflict = this.rebind(d, fresh);
    const results = fresh.reports.flatMap(r => r.results);
    const removed = removedPodcasts(card, results.find(r => r.id === card.id));
    const theirs = new Set([card.id, ...results.filter(r => showsRemovedPodcast(r, removed.keys)).map(r => r.id)]);
    const unticked = this.finalIds().filter(id => theirs.has(id));
    const name = removed.names.join(', ') || card.showName || 'Podcast';
    const shown = this.detail();
    if (!unticked.length || !shown || !this.editable()) {
      this.error.set(conflict);
      this.snackBar.open(`${name} removed`, 'Ok', { duration: 5000 });
      return;
    }
    this.finalIds.update(ids => ids.filter(id => !theirs.has(id)));
    this.dirty.set(true);
    try {
      await this.saveReviewInternal(shown);
    } catch (e) {
      this.error.set(`The podcast was removed, but the review was not saved. ${describeSubmissionError(e)}`);
      return;
    }
    this.snackBar.open(`${name} removed. ${unticked.length} pick(s) unticked and saved.`, 'Ok', { duration: 8000 });
    try {
      this.rebind(shown, await firstValueFrom(this.service.get(d.id)));
    } catch (e) {
      this.error.set(`The podcast was removed and the review saved, but the page could not be refreshed. Reload the page. ${describeSubmissionError(e)}`);
    }
  }

  /** The removal went through but the re-read failed, so only the card it came from is known to be the podcast's. */
  private untickUnread(card: DiscoveryResult, error: unknown): void {
    const ticked = this.editable() && this.finalIds().includes(card.id);
    if (ticked) {
      this.finalIds.update(ids => ids.filter(id => id !== card.id));
      this.dirty.set(true);
    }
    const next = ticked
      ? 'This card has been unticked but that is not saved yet, and other picks of the podcast may still be ticked: save the draft, then reload the page.'
      : 'Picks of that podcast may still be ticked: save any changes, then reload the page.';
    this.error.set(`The podcast was removed, but the submission could not be re-read. ${next} ${describeSubmissionError(error)}`);
  }

  async saveDraft(): Promise<void> {
    const d = this.detail();
    if (!d || !this.editable()) return;
    await this.run(async () => {
      await this.saveReviewInternal(d);
      this.snackBar.open('Review saved', 'Ok', { duration: 4000 });
    });
  }

  async apply(): Promise<void> {
    const d = this.detail();
    if (!d || !this.editable()) return;
    await this.run(async () => {
      const etag = this.dirty() ? await this.saveReviewInternal(d) : d.etag;
      let acceptedIds = this.finalIds();
      let languageDecisions: Record<string, string> | undefined;
      let kindDecisions: Record<string, string> | undefined;
      let selectedKindKeys: Record<string, string> | undefined;
      let identityDecisions: Record<string, string> | undefined;
      let selectedIdentityKeys: Record<string, string> | undefined;
      let resp = await firstValueFrom(this.service.apply(d.id, etag, acceptedIds));

      const languageRequired = resp.outcome?.languageDecisionsRequired ?? [];
      if (languageRequired.length > 0) {
        const language = await promptUnsupportedLanguages(this.dialog, languageRequired, acceptedIds);
        acceptedIds = language.idsToCreate;
        if (acceptedIds.length === 0) {
          this.snackBar.open('Nothing was created', 'Ok', { duration: 4000 });
          return;
        }
        languageDecisions = language.languageDecisions;
        resp = await firstValueFrom(this.service.apply(
          d.id, resp.etag ?? etag, acceptedIds, { languageDecisions }));
      }

      const kindRequired = resp.outcome?.kindDecisionsRequired ?? [];
      if (kindRequired.length > 0) {
        const kind = await promptDiscoveryKinds(this.dialog, kindRequired, acceptedIds);
        acceptedIds = kind.idsToCreate;
        if (acceptedIds.length === 0) {
          this.snackBar.open('Nothing was created', 'Ok', { duration: 4000 });
          return;
        }
        kindDecisions = kind.kindDecisions;
        selectedKindKeys = kind.selectedKindKeys;
        resp = await firstValueFrom(this.service.apply(
          d.id, resp.etag ?? etag, acceptedIds, {
            ...(languageDecisions ? { languageDecisions } : {}),
            kindDecisions,
            ...(selectedKindKeys && Object.keys(selectedKindKeys).length > 0 ? { selectedKindKeys } : {})
          }));
      }

      const identityRequired = resp.outcome?.identityDecisionsRequired ?? [];
      if (identityRequired.length > 0) {
        const identity = await promptAmbiguousIdentities(this.dialog, identityRequired, acceptedIds);
        acceptedIds = identity.idsToCreate;
        if (acceptedIds.length === 0) {
          this.snackBar.open('Nothing was created', 'Ok', { duration: 4000 });
          return;
        }
        identityDecisions = identity.identityDecisions;
        selectedIdentityKeys = identity.selectedIdentityKeys;
        const decisions: DiscoverySubmissionCreateDecisions = {
          ...(languageDecisions ? { languageDecisions } : {}),
          ...(kindDecisions ? { kindDecisions } : {}),
          ...(selectedKindKeys && Object.keys(selectedKindKeys).length > 0 ? { selectedKindKeys } : {}),
          identityDecisions,
          ...(Object.keys(selectedIdentityKeys).length > 0 ? { selectedIdentityKeys } : {})
        };
        resp = await firstValueFrom(this.service.apply(d.id, resp.etag ?? etag, acceptedIds, decisions));
      }

      if (resp.status === 'Applying') {
        this.notifyQueued();
        return;
      }
      const failedCount = (resp.itemOutcomes ?? []).filter(o => o.state === 'Failed').length;
      this.notifyWithReview(
        resp.status === 'Applied' ? 'Applied' : `${submissionStatusLabel(resp.status)}${failedCount ? `: ${failedCount} item(s) failed` : ''}`,
        resp.itemOutcomes);
    });
  }

  async retry(): Promise<void> {
    const d = this.detail();
    if (!d || !this.retryable()) return;
    await this.run(async () => {
      let abandonIds = this.abandonIds();
      let languageDecisions: Record<string, string> | undefined;
      let kindDecisions: Record<string, string> | undefined;
      let selectedKindKeys: Record<string, string> | undefined;
      let identityDecisions: Record<string, string> | undefined;
      let selectedIdentityKeys: Record<string, string> | undefined;
      let resp = await firstValueFrom(this.service.retry(d.id, d.etag, abandonIds));

      const languageRequired = resp.outcome?.languageDecisionsRequired ?? [];
      if (languageRequired.length > 0) {
        // Retry abandons cancelled prompted ids; create-set is the non-cancelled prompted ids only.
        const language = await promptUnsupportedLanguages(this.dialog, languageRequired, []);
        abandonIds = [...new Set([...abandonIds, ...language.cancelledIds])];
        if (language.idsToCreate.length === 0) {
          // Cancel-all: still POST abandon so Failed items are not re-prompted forever.
          await firstValueFrom(this.service.retry(d.id, resp.etag ?? d.etag, abandonIds));
          this.snackBar.open('Nothing was created', 'Ok', { duration: 4000 });
          return;
        }
        languageDecisions = language.languageDecisions;
        resp = await firstValueFrom(this.service.retry(
          d.id, resp.etag ?? d.etag, abandonIds, { languageDecisions }));
      }

      const kindRequired = resp.outcome?.kindDecisionsRequired ?? [];
      if (kindRequired.length > 0) {
        const kind = await promptDiscoveryKinds(this.dialog, kindRequired, []);
        abandonIds = [...new Set([...abandonIds, ...kind.cancelledIds])];
        if (kind.idsToCreate.length === 0) {
          await firstValueFrom(this.service.retry(
            d.id, resp.etag ?? d.etag, abandonIds,
            languageDecisions ? { languageDecisions } : undefined));
          this.snackBar.open('Nothing was created', 'Ok', { duration: 4000 });
          return;
        }
        kindDecisions = kind.kindDecisions;
        selectedKindKeys = kind.selectedKindKeys;
        resp = await firstValueFrom(this.service.retry(
          d.id, resp.etag ?? d.etag, abandonIds, {
            ...(languageDecisions ? { languageDecisions } : {}),
            kindDecisions,
            ...(selectedKindKeys && Object.keys(selectedKindKeys).length > 0 ? { selectedKindKeys } : {})
          }));
      }

      const identityRequired = resp.outcome?.identityDecisionsRequired ?? [];
      if (identityRequired.length > 0) {
        const identity = await promptAmbiguousIdentities(this.dialog, identityRequired, []);
        abandonIds = [...new Set([...abandonIds, ...identity.cancelledIds])];
        if (identity.idsToCreate.length === 0) {
          resp = await firstValueFrom(this.service.retry(
            d.id, resp.etag ?? d.etag, abandonIds, {
              ...(languageDecisions ? { languageDecisions } : {}),
              ...(kindDecisions ? { kindDecisions } : {}),
              ...(selectedKindKeys && Object.keys(selectedKindKeys).length > 0 ? { selectedKindKeys } : {})
            }));
          this.notifyWithReview(`Retry: ${submissionStatusLabel(resp.status)}`, resp.itemOutcomes);
          return;
        }
        identityDecisions = identity.identityDecisions;
        selectedIdentityKeys = identity.selectedIdentityKeys;
        const decisions: DiscoverySubmissionCreateDecisions = {
          ...(languageDecisions ? { languageDecisions } : {}),
          ...(kindDecisions ? { kindDecisions } : {}),
          ...(selectedKindKeys && Object.keys(selectedKindKeys).length > 0 ? { selectedKindKeys } : {}),
          identityDecisions,
          ...(Object.keys(selectedIdentityKeys).length > 0 ? { selectedIdentityKeys } : {})
        };
        resp = await firstValueFrom(this.service.retry(d.id, resp.etag ?? d.etag, abandonIds, decisions));
      }

      if (resp.status === 'Applying') {
        this.notifyQueued();
        return;
      }
      this.notifyWithReview(`Retry: ${submissionStatusLabel(resp.status)}`, resp.itemOutcomes);
    });
  }

  /** Admin override with confirmation; reloads after. */
  async changeState(): Promise<void> {
    const d = this.detail();
    const status = this.newStatus();
    if (!d || !this.isAdmin() || !status) return;
    const confirmed = await firstValueFrom(this.dialog.open(ConfirmComponent, {
      data: {
        title: 'Change submission state',
        question: `Change this submission from ${d.status} to ${status}? Reports and item outcomes are not changed.`
      },
      disableClose: true,
      autoFocus: true
    }).afterClosed());
    if (confirmed?.result !== true) return;
    await this.run(async () => {
      const resp = await firstValueFrom(this.service.changeState(d.id, status, d.etag, this.stateReason()));
      this.newStatus.set('');
      this.stateReason.set('');
      this.snackBar.open(`State changed to ${submissionStatusLabel(resp.status)}`, 'Ok', { duration: 8000 });
    });
  }

  async release(): Promise<void> {
    const d = this.detail();
    if (!d || !this.releasable()) return;
    await this.run(async () => {
      await firstValueFrom(this.service.release(d.id, d.etag, this.releaseReason()));
      this.releaseReason.set('');
      this.snackBar.open('Released. Reports are back in discovery.', 'Ok', { duration: 8000 });
    });
  }

  /** Snackbar with a Review action to the episode edit page when episodes were ingested (mirrors normal discovery submit). */
  private notifyWithReview(message: string, outcomes: DiscoverySubmissionDetail['itemOutcomes']): void {
    const ids = this.isCurator() ? succeededEpisodeIds(outcomes) : [];
    const ref = this.snackBar.open(message, ids.length ? 'Review' : 'Ok', { duration: 10000 });
    if (ids.length) {
      ref.onAction().subscribe(() => this.router.navigate(episodesReviewRoute(ids)));
    }
  }

  /** Run a command, then reload for fresh state/etag; failures are shown and also reload. */
  private statusBefore: DiscoverySubmissionStatus | null = null;

  private async run(command: () => Promise<void>): Promise<void> {
    this.statusBefore = this.detail()?.status ?? null;
    this.busy.set(true);
    this.error.set(null);
    let message: string | null = null;
    let transport = false;
    try {
      await command();
    } catch (e) {
      // A dropped / timed-out request may still have been queued: re-read instead of showing a raw network error.
      transport = isApplyTransportError(e);
      message = transport ? null : describeSubmissionError(e);
    }
    const keepEdits = message !== null || transport ? this.snapshotEdits() : null;
    await this.load();
    const after = this.detail();
    if (after?.status === 'Applying') {
      // Running in the background (this or another tab): the banner explains, and load() is polling.
      message = null;
    } else if (transport) {
      if (!after || this.error()) {
        message = 'Could not reach the server. If you applied, it may still be running: reload in a moment to check.';
      } else if (after.status === 'Pending' || after.status === this.statusBefore) {
        message = 'The connection dropped before the server answered and the submission has not changed. Try again.';
      } else {
        this.notifyFinished(after);
      }
    }
    if (keepEdits) {
      // Keep the supervisor's unsaved work if a command failed.
      this.finalIds.set(keepEdits.finalIds);
      this.reportComment.set(keepEdits.reportComment);
      this.itemComments.set(keepEdits.itemComments);
      this.reportCommentOpen.set(keepEdits.reportCommentOpen);
      this.openCommentIds.set(keepEdits.openCommentIds);
      this.dirty.set(keepEdits.dirty);
    }
    if (message) {
      this.error.set(message);
    }
    this.busy.set(false);
  }

  private snapshotEdits() {
    return {
      finalIds: this.finalIds(),
      reportComment: this.reportComment(),
      itemComments: this.itemComments(),
      reportCommentOpen: this.reportCommentOpen(),
      openCommentIds: this.openCommentIds(),
      dirty: this.dirty()
    };
  }

  protected backLink(): string {
    return this.router.url.startsWith('/discovery-review') ? '/discovery-review' : '/discovery-submissions';
  }

  private normalize(result: DiscoveryResult): DiscoveryResult {
    const released = typeof result.released === 'string' ? new Date(result.released) : result.released;
    return { ...result, released, acceptProbability: result.acceptProbability ?? null, autoHidden: result.autoHidden ?? false };
  }
}
