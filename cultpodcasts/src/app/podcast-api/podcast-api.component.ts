import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { nextLegacyNameLatch, normalizePlayableHit, playableSeriesField, rewritePlayableSeriesField, subjectsAnySearchIn } from '../playable-search-hit';
import { SearchResult } from '../search-result.interface';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { combineLatest } from 'rxjs/internal/observable/combineLatest';
import { Observable, skip, Subject, takeUntil } from 'rxjs';
import { SiteService } from '../site.service';
import { ODataService } from '../odata.service';
import { environment } from './../../environments/environment';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatButtonModule } from '@angular/material/button';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { EditEpisodeDialogComponent } from '../edit-episode-dialog/edit-episode-dialog.component';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarRef, TextOnlySnackBar } from '@angular/material/snack-bar';
import { IndexDialogComponent, IndexDialogData } from '../index-dialog/index-dialog.component';
import { PodcastIndexDialogResult } from '../index-podcast-response.interface';
import { notifyPodcastIndexDialogResult } from '../podcast-index-from-dialog';
import { EditPodcastDialogComponent } from '../edit-podcast-dialog/edit-podcast-dialog.component';
import { EditPodcastDialogResponse, podcastPostUpdateFlags } from '../edit-podcast-dialog-response.interface';
import { applyTransferredPodcastKindClose } from '../catalogue-links';
import { SubmitPodcastComponent } from '../submit-podcast/submit-podcast.component';
import { ShareMode } from '../share-mode.enum';
import { SendPodcastComponent } from '../send-podcast/send-podcast.component';
import { SubmitDialogResponse } from '../submit-dialog-response.interface';
import { Share } from '../share.interface';
import { RenamePodcastDialogComponent } from '../rename-podcast-dialog/rename-podcast-dialog.component';
import { PodcastMergePreviewDialogComponent } from '../podcast-merge-preview-dialog/podcast-merge-preview-dialog.component';
import { SearchResultsFacets } from '../search-results-facets.interface';
import { FacetState } from '../facet-state.interface';
import { SubmitUrlOriginResponseSnackbarComponent } from '../submit-url-origin-response-snackbar/submit-url-origin-response-snackbar.component';
import { ScrollDispatcher } from '@angular/cdk/scrolling';
import { InfiniteScrollStrategy } from '../infinite-scroll-strategy';
import { EditEpisodeDialogResponse } from '../edit-episode-dialog-response.interface';
import { episodeEditResultMessage } from '../social-retract-result';
import { RenamePodcastDialogResponse } from "../rename-podcast-dialog-response.interface";
import { SearchIndexerState } from '@cultpodcasts/contracts';
import { EpisodePosterComponent } from '../episode-poster/episode-poster.component';
import { SiteLoadingComponent } from '../site-loading/site-loading.component';
import { BrowseLoadingSkeletonComponent } from '../browse-loading-skeleton/browse-loading-skeleton.component';
import { BrowseFacetScrollerDirective } from '../browse-facet-scroller.directive';
import { SearchDisplayEpisode } from '../search-result-links';
import { startEpisodePlayback } from '../episode-embed';
import { PlayerService } from '../player.service';
import { FragmentHistory, keepOffered, readSubjectsFromFragment, routePathKey, subjectsFragment, writeUrlFragment } from '../browse-filter-params';
import { displayCatalogName } from '../display-catalog-name';
import { podcastPageAttachAfterDialog } from '../submit-ingest-ux';
import { confirmPageDropIfOtherSeries, resolveSeriesForAttach } from '../submit-series-conflict';
import { SubmitSeriesResolveService } from '../submit-series-resolve.service';
import { SubmitUrlLookupService } from '../submit-url-lookup.service';
import { GENERIC_SUBMIT_URL_ERROR } from '../submit-url-rejection';

const sortParam: string = "sort";
const pageParam: string = "page";
const sortParamRank: string = "rank";
const sortParamDateAsc: string = "date-asc";
const sortParamDateDesc: string = "date-desc";
import { SearchBusyNoticeComponent } from '../search-busy-notice/search-busy-notice.component';
import { SearchBusyHold, holdBusySearch, isSearchBusy } from '../search-busy';

@Component({
  selector: 'app-podcast-api',
  imports: [
    SearchBusyNoticeComponent,
    MatButtonModule,
    MatMenuModule,
    MatIconModule,
    EpisodePosterComponent,
    SiteLoadingComponent,
    BrowseLoadingSkeletonComponent,
    BrowseFacetScrollerDirective,
  ],
  templateUrl: './podcast-api.component.html',
  styleUrl: './podcast-api.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})

export class PodcastApiComponent {
  protected query = signal<string>("");
  protected sortOrder = signal<string>(sortParamDateDesc);
  private page: number = 1;
  private filter: string | null = null;

  protected podcastName = signal<string>("");
  private legacyNames = false;
  sortParamRank: string = sortParamRank;
  sortParamDateAsc: string = sortParamDateAsc;
  sortParamDateDesc: string = sortParamDateDesc;
  protected results = signal<SearchResult[]>([]);
  protected count = signal<number>(0);
  protected errorMessage = signal<string>("");
  /** #904: set while search is still busy after its automatic retry. */
  protected searchBusy = signal<SearchBusyHold | null>(null);
  /** Emits when a newer search replaces the one in flight, which drops it and any retry it is waiting on. */
  private readonly superseded = new Subject<void>();
  /** True until the latest search answers, so scrolling does not ask for a next page and replace it. */
  private searching = false;
  protected isLoading = signal<boolean>(true);
  protected facets = signal<SearchResultsFacets>({});
  protected readonly playerService = inject(PlayerService);
  protected readonly displayCatalogName = displayCatalogName;
  protected subjects = signal<string[]>([]);
  private subjectsFilter: string = "";
  /** Subject chips from the URL fragment, applied once the podcast-wide subject facets are known. */
  private pendingSubjects: string[] = [];
  /** The fragment last read from or written to the URL; the route snapshot lags a pending navigation. */
  private urlFragment: string | null = null;
  /** Path and query (no fragment) of the loaded page, to tell Back/Forward between filters from a new page. */
  private pathKey = '';
  protected isSubsequentLoading = signal<boolean>(false);
  private scrollSubscribed = false;
  private destroyRef = inject(DestroyRef);
  private readonly untilDestroyed = takeUntilDestroyed() as <T>(source: Observable<T>) => Observable<T>;
  private route = inject(ActivatedRoute);
  private location = inject(Location);
  protected auth = inject(AuthServiceWrapper);
  protected authRoles = toSignal(this.auth.roles, { initialValue: [] as string[] });
  protected isSignedIn = toSignal(this.auth.isSignedIn, { initialValue: false });

  constructor(
    private router: Router,
    private siteService: SiteService,
    private oDataService: ODataService,
    private snackBar: MatSnackBar,
    private dialog: MatDialog,
    private scrollDispatcher: ScrollDispatcher,
    private infiniteScrollStrategy: InfiniteScrollStrategy,
    private seriesResolve: SubmitSeriesResolveService,
    private submitLookup: SubmitUrlLookupService
  ) {
  }

  ngOnInit() {
    this.populatePage();
  }

  populatePage() {
    combineLatest(
      [this.route.params, this.route.queryParams],
      (params: Params, queryParams: Params) => ({ params, queryParams })
    ).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((res: { params: Params; queryParams: Params }) => {
      this.pathKey = routePathKey(res.params, res.queryParams);
      const navigation = this.router.currentNavigation();
      let initial = true;
      if (navigation) {
        const facetState = navigation.extras.state as FacetState;
        if (facetState) {
          initial = false;
          this.facets.set(facetState.searchResultsFacets);
          this.subjects.set(facetState.subjects!);
        }
      }
      this.urlFragment = this.route.snapshot?.fragment || null;
      if (initial) {
        // Start from podcast-wide facets; chips come back from the fragment.
        this.setSubjects([]);
        this.pendingSubjects = readSubjectsFromFragment(this.urlFragment);
      }
      const { params, queryParams } = res;
      this.podcastName.set(params["podcastName"] ?? "");
      let query = params["query"] ?? "";
      this.isLoading.set(true);
      this.isSubsequentLoading.set(false);
      this.query.set(query);
      this.siteService.setQuery(this.query());
      this.siteService.setPodcast(this.podcastName());
      this.siteService.setSubject(null);
      if (queryParams[pageParam]) {
        this.page = parseInt(queryParams[pageParam]);
      } else {
        this.page = 1;
      }
      if (queryParams[sortParam]) {
        this.sortOrder.set(queryParams[sortParam]);
      } else {
        if (this.query()) {
          this.sortOrder.set(sortParamRank);
        } else {
          this.sortOrder.set(sortParamDateDesc);
        }
      }
      this.filter = `(${playableSeriesField(this.legacyNames)} eq '${this.podcastName().replaceAll("'", "''")}')`;
      this.siteService.setFilter(this.filter);
      this.execSearch(initial, initial);
    });
    // skip(1): the current fragment is the page load's; later ones are Back/Forward or echoes.
    this.route.fragment.pipe(
      skip(1),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(fragment => this.restoreFromFragment(fragment || null));
  }

  /**
   * Back/Forward between filter states on this page: the path and query are
   * unchanged and the fragment is not the one this page last wrote, so select
   * the chips it names and search again, as on first load. A fragment that
   * arrives with a new path or query is left to populatePage.
   */
  private restoreFromFragment(fragment: string | null): void {
    if (fragment === this.urlFragment) {
      return;
    }
    const snapshot = this.route.snapshot;
    if (!snapshot || routePathKey(snapshot.params, snapshot.queryParams) !== this.pathKey) {
      return;
    }
    this.urlFragment = fragment;
    this.setSubjects([]);
    this.pendingSubjects = readSubjectsFromFragment(fragment);
    this.page = 1;
    this.execSearch(true, true);
  }

  execSearch(reset: boolean, subsequent: boolean) {
    var sort: string = "";
    if (this.sortOrder() == "date-asc") {
      sort = "release asc";
    } else if (this.sortOrder() == "date-desc") {
      sort = "release desc";
    }
    this.superseded.next();
    this.searching = true;
    this.searchBusy.set(null);
    // A fresh search replaces any next page still coming, so its spinner goes too.
    if (reset) {
      this.isSubsequentLoading.set(false);
    }
    this.oDataService.getEntitiesWithFacets<SearchResult>(
      new URL("/search", environment.api).toString(),
      {
        search: this.query(),
        filter:
          this.filter +
          this.subjectsFilter,
        searchMode: 'any',
        queryType: 'simple',
        count: true,
        skip: this.infiniteScrollStrategy.getSkip(this.page),
        top: this.infiniteScrollStrategy.getTake(this.page),
        facets: ["subjects,count:1000,sort:count"],
        orderby: sort
      }).pipe(
        takeUntil(this.superseded),
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: data => {
          this.searching = false;
          if (subsequent && this.applyPendingSubjects(data.facets)) {
            return;
          }
          const count = data.metadata.get("count");
          this.count.set(count);
          if (!this.scrollSubscribed && data.entities.length && !this.results().length) {
            this.scrollSubscribed = true;
            this.scrollDispatcher.scrolled().pipe(
              takeUntilDestroyed(this.destroyRef)
            ).subscribe(async () => {
              if (this.results().length < count &&
                this.isScrolledToBottom() &&
                !this.isSubsequentLoading() && !this.searchBusy() && !this.searching) {
                this.isSubsequentLoading.set(true);
                this.page++;
                this.execSearch(false, false);
              }
            });
          }
          if (reset) {
            this.results.set(data.entities.map(hit => normalizePlayableHit(hit)));
          } else {
            this.results.update(v => v.concat(data.entities.map(hit => normalizePlayableHit(hit))));
          }
          this.isSubsequentLoading.set(false);
          if (subsequent) {
            this.facets.set({
              podcastName: data.facets.podcastName,
              subjects: data.facets.subjects?.filter(x => !x.value.startsWith("_"))
            });
          }
          this.isLoading.set(false);
        },
        error: (e) => {
          this.searching = false;
          if (this.adoptLegacyField(e)) {
            this.execSearch(reset, subsequent);
            return;
          }
          console.error(e);
          if (isSearchBusy(e)) {
            this.searchBusy.set(holdBusySearch(this.isLoading, this.isSubsequentLoading,
              () => this.execSearch(reset, subsequent)));
            return;
          }
          this.errorMessage.set("Something went wrong. Please try again.");
          this.isLoading.set(false);
        }
      });
  }

  edit(episodeId: string) {
    const dialogRef = this.dialog.open<EditEpisodeDialogComponent, any, EditEpisodeDialogResponse>(EditEpisodeDialogComponent, {
      data: { podcastIdentifier: this.podcastName(), episodeId: episodeId },
      disableClose: true,
      autoFocus: true,
      width: '90%'
    });
    dialogRef.afterClosed().subscribe(async result => {
      const message = episodeEditResultMessage(result);
      if (!message) {
        return;
      }
      const snackBarRef = this.snackBar.open(message, "Review", { duration: result?.updated ? 10000 : 3000 });
      snackBarRef.onAction().subscribe(() => {
        const episode = JSON.stringify([`${result!.podcastId}/${episodeId}`]);
        this.router.navigate(["/episodes", episode])
      });
    });
  }

  editPodcast() {
    const dialogRef = this.dialog.open(EditPodcastDialogComponent, {
      data: { podcastName: this.podcastName() },
      disableClose: true,
      autoFocus: true,
      width: '90%'
    });
    dialogRef.afterClosed().subscribe(async (result: EditPodcastDialogResponse | undefined) => {
      if (applyTransferredPodcastKindClose(result, this.podcastName(), this.snackBar, this.router)) {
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
      } else if (result?.noChange) {
        let snackBarRef = this.snackBar.open("No change", "Ok", { duration: 3000 });
      }
    });
  }

  setSort(sort: string) {
    const query = this.siteService.getSiteData().query;
    const commands = query ? ['/podcast', this.podcastName(), query] : ['/podcast', this.podcastName()];
    var params: Params = {};
    if (this.query()) {
      if (sort != sortParamRank) {
        params[sortParam] = sort;
      }
    } else {
      if (sort != sortParamDateDesc) {
        params[sortParam] = sort;
      }
    }
    this.router.navigate(commands, { queryParams: params, fragment: subjectsFragment(this.subjects()) ?? undefined });
  }

  search() {
    const terms = this.query() ? `${this.podcastName()} ${this.query()}` : this.podcastName();
    this.router.navigate(['/search', terms]);
  }

  index() {
    const data: IndexDialogData = { kind: 'podcast', name: this.results()[0].podcastName };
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

  submitUrlForPodcast() {
    this.dialog
      .open(SubmitPodcastComponent, {
        disableClose: true,
        autoFocus: true,
        data: { attachToPage: true }
      })
      .afterClosed()
      .pipe(this.untilDestroyed)
      .subscribe(async result => {
        const attached = await podcastPageAttachAfterDialog({
          rawUrl: result?.url,
          pagePodcastName: this.podcastName(),
          lookupHref: async href => {
            try {
              return await this.submitLookup.lookup(href);
            } catch {
              return 'error';
            }
          },
          resolvePage: name => resolveSeriesForAttach(this.seriesResolve, this.dialog, name),
          confirmOther: (lookup, pagePodcastId, pagePodcastName) =>
            confirmPageDropIfOtherSeries(this.dialog, lookup, pagePodcastId, pagePodcastName)
        });
        if (attached.kind === 'abort') {
          if (attached.reason === 'rejected') {
            this.snackBar.open(attached.message ?? GENERIC_SUBMIT_URL_ERROR, 'Ok', {
              duration: 10000
            });
          } else if (attached.reason === 'resolve' || attached.reason === 'unparseable') {
            this.snackBar.open(
              attached.reason === 'unparseable'
                ? 'Unsupported episode link'
                : 'Could not resolve this series. Choose a catalogue row or try again.',
              'Ok',
              { duration: 5000 }
            );
          }
          return;
        }
        await this.sendPodcast({
          url: attached.url,
          podcastId: attached.podcastId,
          podcastName: attached.podcastName,
          shareMode: ShareMode.Text
        });
      });
  }

  async sendPodcast(share: Share) {
    const dialog = this.dialog.open<SendPodcastComponent, any, SubmitDialogResponse>(SendPodcastComponent, { disableClose: true, autoFocus: true });
    dialog
      .afterClosed()
      .pipe(this.untilDestroyed)
      .subscribe(result => {
        if (result && result.submitted) {
          if (result.originResponse?.success != null) {
            let snackBarRef = this.snackBar.openFromComponent(SubmitUrlOriginResponseSnackbarComponent, { duration: 10000, data: { existingPodcast: true, response: result.originResponse?.success, roles: this.authRoles() } });
          } else {
            let snackBarRef = this.snackBar.open('Podcast Sent!', "Ok", { duration: 3000 });
          }
        }
      });
    await dialog.componentInstance.submit(share);
  }

  /** Admin, read only: what merging another podcast into this one would do (website #829). */
  previewMerge() {
    this.dialog.open(PodcastMergePreviewDialogComponent, {
      data: { podcastName: this.podcastName() },
      autoFocus: true,
      width: '90%',
      maxWidth: '760px'
    });
  }

  renamePodcast() {
    const dialogRef = this.dialog.open<RenamePodcastDialogComponent, any, RenamePodcastDialogResponse>(RenamePodcastDialogComponent, {
      data: { podcastName: this.podcastName() },
      disableClose: true,
      autoFocus: true
    });
    dialogRef.afterClosed().subscribe(async result => {
      let snackBarRef: MatSnackBarRef<TextOnlySnackBar> | undefined;
      let indexStatusMessage: string = "Index state unknown.";
      const state = result?.searchIndexerState;
      if (state !== undefined) {
        if (state === SearchIndexerState.Executed) {
          indexStatusMessage = "Index updated.";
        } else if (state === SearchIndexerState.Failure) {
          indexStatusMessage = "Index update failed.";
        } else if (state === SearchIndexerState.TooManyRequests) {
          indexStatusMessage = "Index not updated (too many requests).";
        } else if (state === SearchIndexerState.AlreadyRunning) {
          indexStatusMessage = "Index not updated (indexer already running).";
        } else if (state === SearchIndexerState.EpisodeNotFound) {
          indexStatusMessage = "Index not updated (episode not found).";
        } else if (state === SearchIndexerState.EpisodeIdConflict) {
          indexStatusMessage = "Index not updated (episode ID conflict).";
        } else if (state === SearchIndexerState.NoDocuments) {
          indexStatusMessage = "Index not updated (no documents to index).";
        } else if (state === SearchIndexerState.Unknown) {
          indexStatusMessage = "Index not updated (unknown indexer state).";
        }
      }
      if (result?.updated) {
        snackBarRef = this.snackBar.open(`Podcast name changed to "${result.newPodcastName}". ${indexStatusMessage}`, "Review", { duration: 10000 });
      } else if (result?.noChange) {
        snackBarRef = this.snackBar.open("No change", "Ok", { duration: 3000 });
      }
      if (result?.updated && snackBarRef) {
        snackBarRef.onAction().subscribe(() => {
          this.router.navigate(["/podcast", result.newPodcastName])
        });
      }
    });
  }

  protected sortLabel = computed(() => {
    switch (this.sortOrder()) {
      case sortParamDateAsc:
        return 'Oldest first';
      case sortParamRank:
        return 'Suggestions';
      default:
        return 'Newest first';
    }
  });

  clearSubjects(): void {
    if (this.subjects().length === 0) {
      return;
    }
    this.setSubjects([]);
    this.page = 1;
    this.syncFilterUrl('push');
    this.execSearch(true, false);
  }

  toggleSubject(value: string): void {
    const current = this.subjects();
    const next = current.includes(value)
      ? current.filter((s) => s !== value)
      : [...current, value];
    this.setSubjects(next);
    this.page = 1;
    this.syncFilterUrl('push');
    this.execSearch(true, false);
  }

  private setSubjects(next: string[]): void {
    this.subjects.set(next);
    this.subjectsFilter = subjectsAnySearchIn(next);
  }

  /**
   * After the unfiltered first load, select the subject chips from the URL that
   * this podcast offers (unknown ones are dropped and the URL tidied) and search
   * again. Returns true when it started that search.
   */
  private applyPendingSubjects(facets: SearchResultsFacets): boolean {
    if (this.pendingSubjects.length === 0) {
      return false;
    }
    const requested = this.pendingSubjects;
    this.pendingSubjects = [];
    const offered = facets.subjects?.filter(x => !x.value.startsWith("_"));
    const subjects = keepOffered(requested, offered);
    if (subjects.length !== requested.length) {
      this.setSubjects(subjects);
      this.syncFilterUrl();
    }
    if (subjects.length === 0) {
      return false;
    }
    this.facets.set({ podcastName: facets.podcastName, subjects: offered });
    this.setSubjects(subjects);
    this.page = 1;
    this.execSearch(true, false);
    return true;
  }

  /**
   * Mirror the subject chips into the URL fragment (no scroll). A chip click
   * pushes a history entry so Back/Forward step through selections; tidying
   * the URL replaces. Unchanged state writes nothing.
   */
  private syncFilterUrl(history: FragmentHistory = 'replace'): void {
    const fragment = subjectsFragment(this.subjects());
    if (this.urlFragment === fragment) {
      return;
    }
    this.urlFragment = fragment;
    writeUrlFragment(this.router, this.route, this.location, fragment, history);
  }

  private adoptLegacyField(error: unknown): boolean {
    const next = nextLegacyNameLatch(this.legacyNames, error);
    if (next.retry) {
      this.legacyNames = true;
      this.filter = rewritePlayableSeriesField(this.filter ?? "", true);
      return true;
    }
    if (this.legacyNames && !next.legacyNames) {
      this.legacyNames = false;
      this.filter = rewritePlayableSeriesField(this.filter ?? "", false);
    }
    return false;
  }

  isScrolledToBottom(): boolean {
    const scrollPosition = window.scrollY + window.innerHeight;
    const threshold = document.documentElement.scrollHeight - this.infiniteScrollStrategy.getYThreshold(this.page);
    return scrollPosition >= threshold;
  }

  isSelected(o1: any, o2: any): boolean {
    return true;
  }

  playEpisode(episode: SearchDisplayEpisode): void {
    startEpisodePlayback(episode, (playable) => this.playerService.play(playable));
  }

  isPlayingId(id: string): boolean {
    return this.playerService.episode()?.id === id;
  }

  isQueuedId(id: string): boolean {
    return this.playerService.isQueuedId(id);
  }

}
