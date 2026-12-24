import { AfterViewInit, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnChanges, PLATFORM_ID, SimpleChanges, ViewChild, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { catchError, firstValueFrom, forkJoin, map, Observable, of, Subject, switchMap, take } from 'rxjs';
import { environment } from './../../environments/environment';
import { ApiEpisode } from '../api-episode.interface';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatMenuModule } from '@angular/material/menu';
import { MatIconModule } from '@angular/material/icon';
import { isPlatformBrowser } from '@angular/common';
import { EditEpisodeDialogComponent } from '../edit-episode-dialog/edit-episode-dialog.component';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatButtonModule } from '@angular/material/button';
import { PostEpisodeDialogComponent } from '../post-episode-dialog/post-episode-dialog.component';
import { PostEpisodeDialogData } from '../post-episode-dialog-data.interface';
import { SiteService } from '../site.service';
import { DeleteEpisodeDialogComponent } from '../delete-episode-dialog/delete-episode-dialog.component';
import { EditPodcastDialogData } from '../edit-podcast-dialog-data.interface';
import { EditCatalogueParentDialogData } from '../catalogue-parent-edit-dialog-data';
import { isCardOfCatalogueParent, openCatalogueParentEditDialog } from '../catalogue-parent-edit-dialog';
import { EditPodcastDialogComponent } from '../edit-podcast-dialog/edit-podcast-dialog.component';
import { EditPodcastDialogResponse, podcastPostUpdateFlags } from '../edit-podcast-dialog-response.interface';
import { applyTransferredPodcastKindClose } from '../catalogue-links';
import { isEditableCataloguePlayableKind, openCataloguePlayableEditDialog, playableEditResultMessage } from '../catalogue-playable-edit';
import { episodeEditResultMessage } from '../social-retract-result';
import { CuratorPlayableCardComponent } from '../curator-playable-card/curator-playable-card.component';
import { EditEpisodeDialogResponse } from '../edit-episode-dialog-response.interface';
import { EpisodePublishResponseSnackbarComponent } from '../episode-publish-response-snackbar/episode-publish-response-snackbar.component';
import { isXBudgetExhausted } from '../episode-publish-response.interface';
import { PostEpisodeDialogResponse } from '../post-episode-dialog-response.interface';
import { presentCatalogueIndexResult } from '../catalogue-index-from-dialog';
import { CatalogueIndexDialogResult } from '../catalogue-index-response.interface';
import { hubParentLabel, hubPathCommands } from '../catalogue-hub';
import { IndexDialogComponent, IndexDialogData } from '../index-dialog/index-dialog.component';
import { PodcastIndexDialogResult } from '../index-podcast-response.interface';
import { notifyPodcastIndexDialogResult } from '../podcast-index-from-dialog';
import { EpisodeUpdateService, SavedPodcastRef } from '../episode-update.service';
import { ManualTweetDialogData } from '../manual-tweet-episode-dialog/manual-tweet-dialog-data';
import { ManualTweetEpisodeDialogComponent } from '../manual-tweet-episode-dialog/manual-tweet-episode-dialog.component';
import { untweetWithFallback } from '../untweet-fallback-dialog/untweet-with-fallback';
import {
  armCuratorSnapAfterScroll,
  observeCuratorSnapToolbar,
  syncCuratorSnapOffset,
  toggleCuratorSnapClass
} from '../curator-snap';
import { HeroCurationService } from '../hero-curation.service';
import { isWithinHeroWeek } from '../hero-slides';
import type { NewsReportNewsShowMoveResponse } from '@cultpodcasts/contracts';
import { NewsReportsMoveComponent, SelectedNewsReport } from '../news-reports-move/news-reports-move.component';

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

const sortParamDateAsc: string = "date-asc";
const sortParamDateDesc: string = "date-desc";

@Component({
  selector: 'app-episodes-api',
  imports: [
    MatProgressBarModule,
    MatButtonModule,
    MatMenuModule,
    MatIconModule,
    CuratorPlayableCardComponent,
    NewsReportsMoveComponent,
  ],
  templateUrl: './episodes-api.component.html',
  styleUrl: './episodes-api.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EpisodesApiComponent implements AfterViewInit, OnChanges {
  /** When set, load these episodes instead of the `:episodeIds` route param (e.g. embedded on /discovery-review/:id). */
  readonly episodeIdsInput = input<readonly string[] | undefined>(undefined, { alias: 'episodeIds' });
  /** Embedded in another page: no snap toolbar, no site query/podcast/subject reset, compact heading. */
  readonly embedded = input<boolean>(false);
  /** Heading text (defaults to the /episodes page title). */
  readonly heading = input<string>('Review Episodes');

  @ViewChild('curatorToolbar', { static: false }) curatorToolbar: ElementRef<HTMLElement> | undefined;

  sortParamDateAsc: string = sortParamDateAsc;
  sortParamDateDesc: string = sortParamDateDesc;

  protected episodes = signal<ApiEpisode[] | undefined>(undefined);
  protected error = signal<boolean>(false);
  protected isLoading = signal<boolean>(true);
  protected sortDirection = signal<string>(sortParamDateDesc);
  protected updatingEpisodeId = signal<string | null>(null);
  protected updatingFlag = signal<'ignored' | 'removed' | 'tweeted' | 'bluesky' | 'subject' | null>(null);
  protected updatingSubjectName = signal<string | null>(null);
  protected addingGuest = signal<Record<string, string>>({});
  protected readonly curatedEpisodeIds = signal<string[]>([]);
  protected readonly curatedUpdatedAt = signal<Date | null>(null);
  protected readonly curatedIdSet = computed(() => new Set(this.curatedEpisodeIds()));
  /** News reports ticked for the bulk Move to show (RPP #1945). Only ever holds ids of news reports in the list. */
  protected readonly selectedReportIds = signal<ReadonlySet<string>>(new Set());
  protected readonly moveOpen = signal(false);
  protected readonly selectedReports = computed<SelectedNewsReport[]>(() =>
    (this.episodes() ?? [])
      .filter(e => this.selectedReportIds().has(e.id))
      .map(e => ({ id: e.id, title: e.title })));
  protected readonly selectedCount = computed(() => this.selectedReports().length);
  /** True while the moved reports are being re-read after a command. */
  protected readonly isRefreshingSelection = signal(false);
  /** True while the bulk move is being sent: the selection must not change and the panel must stay. */
  protected readonly isMovingReports = signal(false);

  private destroyRef = inject(DestroyRef);
  private route = inject(ActivatedRoute);
  protected auth = inject(AuthServiceWrapper);
  protected authRoles = toSignal(this.auth.roles, { initialValue: [] as string[] });
  private readonly platformId = inject(PLATFORM_ID);
  private readonly heroCuration = inject(HeroCurationService);
  private snapOffsetObserver: ResizeObserver | undefined;
  /** Single cancellable load stream: a newer request (ids change / Refresh) cancels any in-flight one. */
  private readonly loadRequests = new Subject<string[]>();
  /** Ids of the last requested load, compared by value to skip identical reloads. */
  private currentIds: string[] | null = null;

  constructor(
    private router: Router,
    private http: HttpClient,
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private siteService: SiteService,
    private episodeUpdate: EpisodeUpdateService
  ) {
    this.destroyRef.onDestroy(() => {
      this.snapOffsetObserver?.disconnect();
      this.snapOffsetObserver = undefined;
      toggleCuratorSnapClass(false);
    });
    this.loadRequests.pipe(
      switchMap(ids => this.fetchEpisodes(ids)),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(episodes => {
      if (episodes) {
        this.episodes.set(episodes);
      }
      this.isLoading.set(false);
    });
  }

  ngOnInit() {
    if (!this.embedded()) {
      this.siteService.setQuery(null);
      this.siteService.setPodcast(null);
      this.siteService.setSubject(null);
    }

    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    void this.fetchHeroCuration();

    if (this.episodeIdsInput() !== undefined) {
      this.loadEpisodes([...(this.episodeIdsInput() ?? [])]);
      return;
    }
    this.route.params.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(params => {
      const serialisedEpisodeId = params['episodeIds'];
      this.loadEpisodes(serialisedEpisodeId ? JSON.parse(serialisedEpisodeId) : []);
    });
  }

  /** Reload the current ids only (no new route subscription, hero refetch or site reset). */
  refresh(): void {
    if (this.currentIds !== null) {
      this.loadEpisodes(this.currentIds, true);
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    const change = changes['episodeIdsInput'];
    if (change && !change.firstChange && isPlatformBrowser(this.platformId)) {
      this.loadEpisodes([...(this.episodeIdsInput() ?? [])]);
    }
  }

  /**
   * Requests a load of these ids; shared by the /episodes route and embedded use.
   * Identical ids (by value) are ignored unless `force` (Refresh), so parent reloads don't wipe card edits.
   */
  protected loadEpisodes(episodeIds: readonly string[], force = false): void {
    const ids = [...episodeIds];
    if (!force && this.currentIds !== null && sameIds(this.currentIds, ids)) {
      return;
    }
    this.currentIds = ids;
    this.clearReportSelection();
    this.loadRequests.next(ids);
  }

  /** Token then every episode; any failure (including the token) shows the error state. Emits null on error. */
  private fetchEpisodes(episodeIds: string[]): Observable<ApiEpisode[] | null> {
    this.isLoading.set(true);
    this.error.set(false);
    this.episodes.set([]);
    if (episodeIds.length === 0) {
      return of([]);
    }
    return this.auth.authService.getAccessTokenSilently({
      authorizationParams: {
        audience: `https://api.cultpodcasts.com/`,
        scope: 'curate'
      }
    }).pipe(
      take(1),
      switchMap(token => {
        const headers = new HttpHeaders().set("Authorization", "Bearer " + token);
        return forkJoin(episodeIds.map(episodeId => {
          const episodeEndpoint = new URL(`/episode/${episodeId}`, environment.api).toString();
          return this.http.get<ApiEpisode>(episodeEndpoint, { headers }).pipe(this.handleRequest(this).bind(this));
        }));
      }),
      map(episodes => episodes.filter((x): x is ApiEpisode => x != null)),
      catchError(e => {
        console.error(e);
        this.error.set(true);
        return of(null);
      })
    );
  }

  ngAfterViewInit() {
    if (!isPlatformBrowser(this.platformId) || this.embedded()) {
      return;
    }
    this.snapOffsetObserver = observeCuratorSnapToolbar(this.curatorToolbar?.nativeElement);
    armCuratorSnapAfterScroll(this.destroyRef, () => {
      syncCuratorSnapOffset(this.curatorToolbar?.nativeElement);
    });
  }

  protected canSelectReport(episode: ApiEpisode): boolean {
    return episode.contentKind === 'NewsReport' && this.authRoles().includes('Curator');
  }

  protected toggleReportSelected(episode: ApiEpisode): void {
    if (!this.canSelectReport(episode)) {
      return;
    }
    const next = new Set(this.selectedReportIds());
    if (!next.delete(episode.id)) {
      next.add(episode.id);
    }
    this.selectedReportIds.set(next);
  }

  protected clearReportSelection(): void {
    this.selectedReportIds.set(new Set());
    this.moveOpen.set(false);
    this.isMovingReports.set(false);
  }

  /**
   * The bulk move's 202 is a command outcome, never a report: re-GET each report the command touched and bind
   * those bodies (CQRS), then drop them from the selection. Reports that were not found or conflicted stay ticked.
   */
  protected async onReportsMoved(outcome: NewsReportNewsShowMoveResponse): Promise<void> {
    const done = [...(outcome.movedReportIds ?? []), ...(outcome.alreadyMovedReportIds ?? [])];
    this.isRefreshingSelection.set(true);
    let reread: boolean[] = [];
    try {
      reread = await Promise.all(done.map(id => this.refreshEpisode(id)));
    } finally {
      this.isRefreshingSelection.set(false);
    }
    const next = new Set(this.selectedReportIds());
    // A report whose card could not be re-read is stale: keep it ticked and say so.
    done.filter((_, i) => reread[i]).forEach(id => next.delete(id));
    if (reread.includes(false)) {
      this.snackBar.open('The move was saved, but some cards could not be re-read. Press Refresh.', 'Ok', { duration: 10000 });
    }
    // The panel stays open so the per-report outcome remains readable; the curator closes it.
    this.selectedReportIds.set(next);
  }

  /** An unfinished move may have written some reports: re-read them all. */
  protected async onReportsRefetch(ids: string[]): Promise<void> {
    this.isRefreshingSelection.set(true);
    try {
      await Promise.all(ids.map(id => this.refreshEpisode(id)));
    } finally {
      this.isRefreshingSelection.set(false);
    }
  }

  handleRequest(that: EpisodesApiComponent) {
    return function (observable: Observable<any>) {
      return observable.pipe(
        map((result) => {
          return result;
        }),
        catchError((err) => {
          console.error(err);
          that.error.set(true);
          return of(null);
        })
      );
    };
  }

  setSort(sort: string) {
    this.sortDirection.set(sort);
    const current = this.episodes();
    if (!current) {
      return;
    }
    if (sort != sortParamDateDesc) {
      this.episodes.set([...current].sort((a: ApiEpisode, b: ApiEpisode) => {
        return a.release.getTime() - b.release.getTime();
      }));
    } else {
      this.episodes.set([...current].sort((a: ApiEpisode, b: ApiEpisode) => {
        return b.release.getTime() - a.release.getTime();
      }));
    }
  }

  editRow(episode: ApiEpisode) {
    const kind = episode.contentKind;
    if (isEditableCataloguePlayableKind(kind)) {
      openCataloguePlayableEditDialog(this.dialog, kind, episode.id).afterClosed().subscribe(async result => {
        const message = playableEditResultMessage(kind, result);
        if (message) {
          this.snackBar.open(message, "Ok", { duration: result?.updated ? 10000 : 3000 });
        }
        if (result?.updated) {
          await this.refreshEpisode(episode.id);
        }
      });
      return;
    }
    this.edit(episode.podcastId!, episode.id);
  }

  edit(podcastId: string, episodeId: string) {
    const dialogRef = this.dialog.open<EditEpisodeDialogComponent, any, EditEpisodeDialogResponse>(EditEpisodeDialogComponent, {
      data: { podcastIdentifier: podcastId, episodeId: episodeId },
      disableClose: true,
      autoFocus: true,
      width: '90%'
    });
    dialogRef.afterClosed().subscribe(async result => {
      const message = episodeEditResultMessage(result);
      if (message) {
        this.snackBar.open(message, "Ok", { duration: result?.updated ? 10000 : 3000 });
      }
      if (result?.updated) {
        await this.refreshEpisode(episodeId);
      }
    });
  }

  isUpdating(episodeId: string): boolean {
    return this.updatingEpisodeId() === episodeId;
  }

  isLoadingIgnored(episodeId: string): boolean {
    return this.isUpdating(episodeId) && this.updatingFlag() === 'ignored';
  }

  isLoadingRemoved(episodeId: string): boolean {
    return this.isUpdating(episodeId) && this.updatingFlag() === 'removed';
  }

  isLoadingTweeted(episodeId: string): boolean {
    return this.isUpdating(episodeId) && this.updatingFlag() === 'tweeted';
  }

  isLoadingBluesky(episodeId: string): boolean {
    return this.isUpdating(episodeId) && this.updatingFlag() === 'bluesky';
  }

  isStatusActionLoading(episodeId: string): boolean {
    return this.isLoadingIgnored(episodeId)
      || this.isLoadingRemoved(episodeId)
      || this.isLoadingTweeted(episodeId)
      || this.isLoadingBluesky(episodeId);
  }

  showHeroPromote(episode: ApiEpisode): boolean {
    return (
      this.authRoles().includes('Curator') &&
      (this.curatedIdSet().has(episode.id) || isWithinHeroWeek(episode.release))
    );
  }

  async togglePromote(episode: ApiEpisode): Promise<void> {
    if (!this.showHeroPromote(episode)) {
      return;
    }
    const previous = this.curatedEpisodeIds();
    const previousUpdatedAt = this.curatedUpdatedAt();
    const wantPromoted = !previous.includes(episode.id);
    this.curatedEpisodeIds.set(
      wantPromoted
        ? [episode.id, ...previous.filter((id) => id !== episode.id)]
        : previous.filter((id) => id !== episode.id)
    );
    try {
      const saved = await this.heroCuration.toggleEpisode(
        episode.id,
        previous,
        previousUpdatedAt
      );
      this.curatedEpisodeIds.set(saved.episodeIds);
      this.curatedUpdatedAt.set(saved.updatedAt);
    } catch {
      this.curatedEpisodeIds.set(previous);
      this.curatedUpdatedAt.set(previousUpdatedAt);
    }
  }

  private async fetchHeroCuration(): Promise<void> {
    const curation = await this.heroCuration.getHeroCuration();
    this.curatedEpisodeIds.set(curation.episodeIds ?? []);
    this.curatedUpdatedAt.set(curation.updatedAt ?? null);
  }

  loadingSubjectName(episodeId: string): string | null {
    if (!this.isUpdating(episodeId) || this.updatingFlag() !== 'subject') {
      return null;
    }
    return this.updatingSubjectName();
  }

  /**
   * Re-read this podcast's cards after an edit-podcast save, so a new default language shows its flag on every
   * card that inherits it (cards with their own episode language are unchanged server-side). No Refresh needed.
   */
  refreshPodcastEpisodes(podcast: SavedPodcastRef): Promise<void> {
    return this.episodeUpdate.refreshPodcastCards(this.episodes, podcast, id => this.isUpdating(id) || !!this.addingGuest()[id]);
  }

  /** Re-GET one card. False when the read failed and the card is left as it was. */
  async refreshEpisode(episodeId: string): Promise<boolean> {
    try {
      const updated = await this.episodeUpdate.fetchEpisode(episodeId);
      this.episodes.set(this.episodeUpdate.replaceEpisode(this.episodes(), updated) ?? []);
      return true;
    } catch (e) {
      console.error(e);
      return false;
    }
  }

  private refreshEpisodesSignal() {
    this.episodes.set([...(this.episodes() ?? [])]);
  }

  private async runEpisodeUpdate(
    episode: ApiEpisode,
    action: () => Promise<ApiEpisode>,
    flag: 'ignored' | 'removed' | 'tweeted' | 'bluesky' | 'subject' | null = null
  ) {
    if (this.isUpdating(episode.id)) {
      return;
    }
    this.updatingEpisodeId.set(episode.id);
    this.updatingFlag.set(flag);
    try {
      const updated = await action();
      this.episodes.set(this.episodeUpdate.replaceEpisode(this.episodes(), updated) ?? []);
    } catch (e) {
      console.error(e);
      this.snackBar.open("Failed to update episode", "Ok", { duration: 5000 });
      throw e;
    } finally {
      this.updatingEpisodeId.set(null);
      this.updatingFlag.set(null);
      this.updatingSubjectName.set(null);
    }
  }

  removeSubject(episode: ApiEpisode, subject: string) {
    if (this.isUpdating(episode.id)) {
      return;
    }
    this.updatingSubjectName.set(subject);
    this.runEpisodeUpdate(episode, () => this.episodeUpdate.removeSubject(episode, subject), 'subject');
  }

  removeGuest(episode: ApiEpisode, guestName: string) {
    this.runEpisodeUpdate(episode, () => this.episodeUpdate.removeGuest(episode, guestName));
  }

  addSuggestedGuest(episode: ApiEpisode, guestName: string) {
    if (this.isUpdating(episode.id) || this.addingGuest()[episode.id]) {
      return;
    }
    const suggestion = episode.guestSuggestions?.find(x => x.person.name === guestName);
    if (!suggestion) {
      return;
    }
    const previousGuests = episode.guestPeople ? [...episode.guestPeople] : [];
    const previousSuggestions = episode.guestSuggestions ? [...episode.guestSuggestions] : [];
    const previousGuestNames = this.episodeUpdate.getGuestNames(episode);

    episode.guestPeople = [...previousGuests, suggestion.person];
    episode.guestSuggestions = previousSuggestions.filter(x => x.person.name !== guestName);
    this.refreshEpisodesSignal();
    this.addingGuest.update(m => ({ ...m, [episode.id]: guestName }));

    const nextGuestNames = previousGuestNames.includes(guestName)
      ? previousGuestNames
      : [...previousGuestNames, guestName];

    this.episodeUpdate.setGuests(episode, nextGuestNames)
      .then(updated => {
        this.episodes.set(this.episodeUpdate.replaceEpisode(this.episodes(), updated) ?? []);
      })
      .catch(e => {
        console.error(e);
        episode.guestPeople = previousGuests;
        episode.guestSuggestions = previousSuggestions;
        this.refreshEpisodesSignal();
        this.snackBar.open("Failed to add guest", "Ok", { duration: 5000 });
      })
      .finally(() => {
        this.addingGuest.update(m => {
          const next = { ...m };
          delete next[episode.id];
          return next;
        });
      });
  }

  loadingGuestName(episodeId: string): string | null {
    return this.addingGuest()[episodeId] ?? null;
  }

  toggleIgnored(episode: ApiEpisode) {
    if (this.isUpdating(episode.id)) {
      return;
    }
    const previousIgnored = episode.ignored;
    const previousRemoved = episode.removed;
    const next = !previousIgnored;
    episode.ignored = next;
    if (next) {
      episode.removed = false;
    }
    this.refreshEpisodesSignal();
    this.runEpisodeUpdate(
      episode,
      () => this.episodeUpdate.toggleIgnored(episode, next),
      'ignored'
    ).catch(() => {
      episode.ignored = previousIgnored;
      episode.removed = previousRemoved;
      this.refreshEpisodesSignal();
    });
  }

  toggleRemoved(episode: ApiEpisode) {
    if (this.isUpdating(episode.id)) {
      return;
    }
    const previousIgnored = episode.ignored;
    const previousRemoved = episode.removed;
    const next = !previousRemoved;
    episode.removed = next;
    if (next) {
      episode.ignored = false;
    }
    this.refreshEpisodesSignal();
    this.runEpisodeUpdate(
      episode,
      () => this.episodeUpdate.toggleRemoved(episode, next),
      'removed'
    ).catch(() => {
      episode.ignored = previousIgnored;
      episode.removed = previousRemoved;
      this.refreshEpisodesSignal();
    });
  }

  toggleTweeted(episode: ApiEpisode) {
    if (this.isUpdating(episode.id)) {
      return;
    }
    if (episode.tweeted) {
      const previous = episode.tweeted;
      episode.tweeted = false;
      this.refreshEpisodesSignal();
      this.runEpisodeUpdate(
        episode,
        () => untweetWithFallback(
          this.episodeUpdate,
          this.dialog,
          episode,
          refreshed => this.episodes.set(this.episodeUpdate.replaceEpisode(this.episodes(), refreshed) ?? [])
        ),
        'tweeted'
      ).catch(() => {
        episode.tweeted = previous;
        this.refreshEpisodesSignal();
      });
      return;
    }
    this.runManualTweet(episode);
  }

  private async runManualTweet(episode: ApiEpisode) {
    if (this.isUpdating(episode.id)) {
      return;
    }
    this.updatingEpisodeId.set(episode.id);
    this.updatingFlag.set('tweeted');
    try {
      const result = await this.episodeUpdate.publishTweet(episode);
      if (result.tweeted) {
        const updated = await this.episodeUpdate.fetchEpisode(episode.id);
        this.episodes.set(this.episodeUpdate.replaceEpisode(this.episodes(), updated) ?? []);
        return;
      }
      if (result.failedTweetContent) {
        const dialogRef = this.dialog.open<ManualTweetEpisodeDialogComponent, ManualTweetDialogData, any>(
          ManualTweetEpisodeDialogComponent,
          {
            data: {
              tweet: result.failedTweetContent,
              episodeId: episode.id,
              xBudgetExhausted: isXBudgetExhausted(result)
            },
            disableClose: true,
            autoFocus: true
          }
        );
        const dialogResult = await firstValueFrom(dialogRef.afterClosed());
        if (dialogResult?.updated) {
          const updated = await this.episodeUpdate.fetchEpisode(episode.id);
          this.episodes.set(this.episodeUpdate.replaceEpisode(this.episodes(), updated) ?? []);
        }
        return;
      }
      this.snackBar.open("Failed to tweet", "Ok", { duration: 5000 });
    } catch (e) {
      console.error(e);
      this.snackBar.open("Failed to tweet", "Ok", { duration: 5000 });
    } finally {
      this.updatingEpisodeId.set(null);
      this.updatingFlag.set(null);
    }
  }

  toggleBluesky(episode: ApiEpisode) {
    if (this.isUpdating(episode.id)) {
      return;
    }
    const previous = episode.bluesky == true;
    const next = !previous;
    episode.bluesky = next;
    this.refreshEpisodesSignal();
    this.runEpisodeUpdate(
      episode,
      () => next ? this.episodeUpdate.postBluesky(episode) : this.episodeUpdate.unpostBluesky(episode),
      'bluesky'
    ).catch(() => {
      episode.bluesky = previous;
      this.refreshEpisodesSignal();
    });
  }

  post(episode: ApiEpisode) {
    const episodeId = episode.id;
    const dialogRef = this.dialog
      .open<PostEpisodeDialogComponent, PostEpisodeDialogData, PostEpisodeDialogResponse>(PostEpisodeDialogComponent, {
        data: { episodeId, contentKind: episode.contentKind },
        disableClose: true,
        autoFocus: true
      });
    dialogRef.afterClosed().subscribe(async result => {
      if (!result || result.closed) {
        return;
      }
      this.snackBar.openFromComponent(EpisodePublishResponseSnackbarComponent,
        { duration: 10000, data: { postEpisodeDialogResponse: result, podcastId: result?.response?.podcastId, episodeId } });
    });
  }

  delete(target: { podcastId?: string; episodeId: string; contentKind?: string | null }) {
    const dialogRef = this.dialog.open(DeleteEpisodeDialogComponent, {
      data: target,
      disableClose: true,
      autoFocus: true
    });
    dialogRef.afterClosed().subscribe(async result => {
      if (result?.deleted) {
        const current = this.episodes();
        if (current) {
          this.episodes.set(current.filter(e => e.id !== target.episodeId));
        }
        this.snackBar.open("Deleted.", "Ok", { duration: 10000 });
      }
    });
  }

  /**
   * News report / TV episode card: edit its news outlet or TV show (same dialog as the hub page menu). After a save,
   * re-read that parent's cards so a changed title regex or default language shows without Refresh, as Edit Podcast does.
   */
  editParent(data: EditCatalogueParentDialogData) {
    openCatalogueParentEditDialog(this.dialog, this.snackBar, data).subscribe(async result => {
      if (!result?.updated) {
        return;
      }
      const ids = (this.episodes() ?? [])
        .filter(e => isCardOfCatalogueParent(e, data) && !this.isUpdating(e.id) && !this.addingGuest()[e.id])
        .map(e => e.id);
      for (const id of ids) {
        await this.refreshEpisode(id);
      }
    });
  }

  editPodcast(data: EditPodcastDialogData) {
    const dialogRef = this.dialog.open(EditPodcastDialogComponent, {
      data,
      disableClose: true,
      autoFocus: true,
      width: '90%'
    });
    dialogRef.afterClosed().subscribe(async (result: EditPodcastDialogResponse | undefined) => {
      if (applyTransferredPodcastKindClose(result, data.podcastName, this.snackBar, this.router)) {
        return;
      }
      if (result?.updated) {
        var message = "Podcast updated";
        const flags = podcastPostUpdateFlags(result.response);
        if (flags.failureIndexingEpisodes) {
          message += ". Some episodes failed to index";
        }
        if (flags.failureDeletingFromIndex) {
          message += ". Some episodes failed to delete from index";
        }
        let snackBarRef = this.snackBar.open(message, "Ok", { duration: 10000 });
        await this.refreshPodcastEpisodes(data);
      } else if (result?.noChange) {
        let snackBarRef = this.snackBar.open("No change", "Ok", { duration: 3000 });
      }
    });
  }

  indexNewsOrg(name: string) {
    const data: IndexDialogData = { kind: 'catalogueParent', hub: 'news', name };
    const dialogRef = this.dialog.open<IndexDialogComponent, IndexDialogData, CatalogueIndexDialogResult>(
      IndexDialogComponent,
      { disableClose: true, autoFocus: true, data }
    );
    dialogRef.afterClosed().subscribe(result => {
      presentCatalogueIndexResult(this.snackBar, result, hubParentLabel('news'), name, () => {
        void this.router.navigate(hubPathCommands('news', name));
      });
    });
  }

  index(podcastName: string) {
    const data: IndexDialogData = { kind: 'podcast', name: podcastName };
    const dialogRef = this.dialog.open<IndexDialogComponent, IndexDialogData, PodcastIndexDialogResult>(
      IndexDialogComponent,
      { disableClose: true, autoFocus: true, data }
    );
    dialogRef.afterClosed().subscribe(async result => {
      if (!result) {
        return;
      }
      if (result.updated) {
        let message = "Podcast Indexed";
        let action = "Ok";
        if (result.episodeIds && result.episodeIds.length > 0) {
          message += `. ${result.episodeIds.length} episode${result.episodeIds.length > 1 ? 's' : ''} updated`;
          action = "Review";
        }
        let snackBarRef = this.snackBar.open(message, action, { duration: 10000 });
        if (result.episodeIds && result.episodeIds.length > 0) {
          snackBarRef.onAction().subscribe(() => {
            const episodeId = JSON.stringify(result.episodeIds);
            this.router.navigate(["/episodes", episodeId])
          });
        }
      } else {
        // 400/404 and 409/504 (alreadyRunning / timedOut) — same copy as Edit/Add Index backlog
        notifyPodcastIndexDialogResult(this.snackBar, result);
      }
    });
  }
}
