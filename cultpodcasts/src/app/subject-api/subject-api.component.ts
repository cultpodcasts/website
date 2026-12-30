import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Subject, map, of, switchMap, takeUntil } from 'rxjs';
import { kindChipsFilter, withNewsShowTvKind } from '../tv-kind-facet';
import { SearchResult } from '../search-result.interface';
import { isUnknownContentKindField, isUnknownSearchFieldError, nextLegacyNameLatch, normalizePlayableHit, playableSeriesField, rewritePlayableSeriesField } from '../playable-search-hit';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { combineLatest } from 'rxjs/internal/observable/combineLatest';
import { NOT_FILM_FILTER, hasFilms, isFilmOnly, showFacetWithoutFilms, withShowFacet } from '../film-shows-facet';
import { SiteService } from '../site.service';
import { ODataService } from '../odata.service'
import { environment } from './../../environments/environment';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatButtonModule } from '@angular/material/button';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { EditSubjectDialogComponent, EditSubjectDialogData, EditSubjectDialogResult } from '../edit-subject-dialog/edit-subject-dialog.component';
import { SearchResultsFacets } from '../search-results-facets.interface';
import { FacetState } from '../facet-state.interface';
import { ScrollDispatcher } from '@angular/cdk/scrolling';
import { InfiniteScrollStrategy } from '../infinite-scroll-strategy';
import {
  ALL_LANGUAGES_VALUE,
  ENGLISH_LANGUAGE_VALUE,
  SubjectLanguageSelection,
  availableLanguageChipValues,
  buildSubjectLangFilter,
  displayedLanguageOptions,
  englishFacetCount,
  languageLabel,
  reconcileLanguageChipsForPodcasts,
  selectionFromChipValues,
  shouldShowLanguageSelector
} from '../subject-language-filter';
import { SearchBusyNoticeComponent } from '../search-busy-notice/search-busy-notice.component';
import { SearchBusyHold, holdBusySearch, isSearchBusy } from '../search-busy';
import { SearchResultFacet } from '../search-result-facet.interface';
import {
  KIND_PARAM,
  LANG_PARAM,
  SHOW_PARAM,
  decodeLanguageParam,
  encodeLanguageParam,
  keepOffered,
  readParamList,
  routeStateKey,
  buildFilterFragment,
  parseFilterFragment,
  writeUrlFragment,
  FragmentHistory
} from '../browse-filter-params';
import { nextLanguageChipValues } from '../language-chip-click';
import { CatalogueCardComponent } from '../catalogue-card/catalogue-card.component';
import { SiteLoadingComponent } from '../site-loading/site-loading.component';
import { BrowseLoadingSkeletonComponent } from '../browse-loading-skeleton/browse-loading-skeleton.component';
import { BrowseFacetScrollerDirective } from '../browse-facet-scroller.directive';
import { SearchDisplayEpisode } from '../search-result-links';
import { startEpisodePlayback } from '../episode-embed';
import { displayCatalogName } from '../display-catalog-name';
import { contentKindLabel } from '../content-kind-label';
import { PlayerService } from '../player.service';
import { ViewerLocaleService } from '../viewer-locale';

const sortParam: string = "sort";
const pageParam: string = "page";
const sortParamRank: string = "rank";
const sortParamDateAsc: string = "date-asc";
const sortParamDateDesc: string = "date-desc";

@Component({
  selector: 'app-subject-api',
  imports: [
    SearchBusyNoticeComponent,
    MatButtonModule,
    MatMenuModule,
    MatIconModule,
    CatalogueCardComponent,
    SiteLoadingComponent,
    BrowseLoadingSkeletonComponent,
    BrowseFacetScrollerDirective,
  ],
  templateUrl: './subject-api.component.html',
  styleUrl: './subject-api.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})

export class SubjectApiComponent {
  protected query = signal<string>("");
  protected sortOrder = signal<string>(sortParamDateDesc);
  private page: number = 1;
  private filter: string | null = null;

  protected subjectName = signal<string>("");
  protected count = signal<number>(0);
  sortParamRank: string = sortParamRank;
  sortParamDateAsc: string = sortParamDateAsc;
  sortParamDateDesc: string = sortParamDateDesc;
  protected auth = inject(AuthServiceWrapper);
  private readonly viewerLocale = inject(ViewerLocaleService).locale;
  protected authRoles = toSignal(this.auth.roles, { initialValue: [] as string[] });
  protected isSignedIn = toSignal(this.auth.isSignedIn, { initialValue: false });
  protected podcasts = signal<string[]>([]);
  protected kinds = signal<string[]>([]);
  protected readonly contentKindLabel = contentKindLabel;
  protected readonly playerService = inject(PlayerService);
  protected readonly displayCatalogName = displayCatalogName;
  private podcastFilter: string = "";
  private kindsFilter: string = "";
  /** include until the index says contentKind is missing. probing is the one retry without it. */
  private contentKindMode: "include" | "probing" | "omit" = "include";
  private legacyNames = false;
  protected languageSelection = signal<SubjectLanguageSelection>({ mode: "english" });
  protected langFilter = computed(() => buildSubjectLangFilter(this.languageSelection()));
  protected selectedLanguageValues = signal<string[]>([ENGLISH_LANGUAGE_VALUE]);
  /** False while the language filter is on its default; the first chip click then starts afresh. */
  private languageTouched = false;
  /** A `#lang=` selection was just restored; drop codes the subject does not offer. */
  private pruneRestoredLanguages = false;
  /** Shows from the URL, applied once the subject-wide show facets are known. */
  private pendingShows: string[] = [];
  /** Kinds from the URL, applied once the subject-wide contentKind facets are known. */
  private pendingKinds: string[] = [];
  private routeParams: Params = {};
  private routeQueryParams: Params = {};
  private routeKey: string | null = null;
  protected languageOptions = signal<SearchResultFacet[]>([]);
  protected englishLanguageCount = signal<number>(0);
  readonly englishLanguageValue = ENGLISH_LANGUAGE_VALUE;
  readonly allLanguagesValue = ALL_LANGUAGES_VALUE;
  private destroyRef = inject(DestroyRef);
  private route = inject(ActivatedRoute);
  private location = inject(Location);
  protected facets = signal<SearchResultsFacets>({});
  /** #662: with only films selected there is no Shows row (films are not filterable by show). */
  protected readonly filmOnly = computed(() => isFilmOnly(this.kinds()));
  protected errorMessage = signal<string>("");
  /** #904: set while search is still busy after its automatic retry. */
  protected searchBusy = signal<SearchBusyHold | null>(null);
  /** Emits when a newer search replaces the one in flight, which drops it and any retry it is waiting on. */
  private readonly superseded = new Subject<void>();
  /** True until the latest search answers, so scrolling does not ask for a next page and replace it. */
  private searching = false;
  /** The language-chip lookup is dropped by the next one, or by a search that reloads the chips itself. */
  private readonly supersededRefresh = new Subject<void>();
  protected isLoading = signal<boolean>(true);
  protected isSubsequentLoading = signal<boolean>(false);
  protected results = signal<SearchResult[]>([]);
  private scrollSubscribed = false;

  constructor(
    private router: Router,
    private siteService: SiteService,
    private oDataService: ODataService,
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private scrollDispatcher: ScrollDispatcher,
    private infiniteScrollStrategy: InfiniteScrollStrategy
  ) {
  }

  ngOnInit() {
    this.populatePage();
  }

  populatePage() {
    combineLatest(
      [this.route.params, this.route.queryParams, this.route.fragment],
      (params: Params, queryParams: Params, fragment: string | null) => ({
        params,
        queryParams,
        fragment,
      })
    ).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((res: { params: Params; queryParams: Params; fragment: string | null }) => {
      const { params, queryParams } = res;
      const key = routeStateKey(params, queryParams, res.fragment);
      if (key === this.routeKey) {
        // This page wrote the URL (filter chip click); state and results are current.
        return;
      }
      this.routeKey = key;
      this.routeParams = params;
      this.routeQueryParams = queryParams;
      const navigation = this.router.currentNavigation();
      let initial = true;
      if (navigation) {
        const facetState = navigation.extras.state as FacetState;
        if (facetState) {
          initial = false;
          this.facets.set(facetState.searchResultsFacets);
          this.podcasts.set(facetState.podcasts!);
        }
      }
      if (initial) {
        this.restoreFiltersFromUrl(parseFilterFragment(res.fragment));
      }
      this.subjectName.set(params["subjectName"]);
      this.isLoading.set(true);
      this.isSubsequentLoading.set(false);
      this.query.set(params["query"] ?? "");
      this.siteService.setQuery(this.query());
      this.siteService.setPodcast(null);
      this.siteService.setSubject(this.subjectName());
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
      this.filter = `subjects/any(s: s eq '${this.subjectName().replaceAll("'", "''")}')`;
      this.siteService.setFilter(this.filter);
      this.execSearch(initial, initial);
    });
  }

  execSearch(initial: boolean, subsequent: boolean) {
    var sort: string = "";
    if (this.sortOrder() == "date-asc") {
      sort = "release asc";
    } else if (this.sortOrder() == "date-desc") {
      sort = "release desc";
    }

    const baseFilter = this.filter + this.showsClause();
    this.superseded.next();
    if (subsequent) {
      this.supersededRefresh.next();
    }
    this.searching = true;
    this.searchBusy.set(null);
    // A fresh search replaces any next page still coming, so its spinner goes too.
    if (initial) {
      this.isSubsequentLoading.set(false);
    }
    const holdWhenBusy = (e: unknown): boolean => {
      if (!isSearchBusy(e)) {
        return false;
      }
      this.searchBusy.set(holdBusySearch(this.isLoading, this.isSubsequentLoading,
        () => this.execSearch(initial, subsequent)));
      return true;
    };
    // Facets must omit the language filter so Azure returns non-null lang buckets.
    // Kind narrows results only, so Shows and Language chips stay subject-wide.
    // Result filter is read at request time so an All-language fallback can widen it first.
    const runResults = (facetsFromResponse?: SearchResultsFacets, facetCount?: number) => {
      const resultFilter = baseFilter + this.requestedKindsFilter() + this.langFilter();
      this.oDataService.getEntitiesWithFacets<SearchResult>(
        new URL("/search", environment.api).toString(),
        {
          search: this.query(),
          filter: resultFilter,
          searchMode: 'any',
          queryType: 'simple',
          count: true,
          skip: this.infiniteScrollStrategy.getSkip(this.page),
          top: this.infiniteScrollStrategy.getTake(this.page),
          facets: subsequent
            ? []
            : [`${playableSeriesField(this.legacyNames)},count:1000,sort:count`, "subjects,count:10,sort:count"],
          orderby: sort
        }).pipe(takeUntil(this.superseded), takeUntilDestroyed(this.destroyRef)).subscribe(
          {
            next: data => {
              this.searching = false;
              // The click already wrote `#kind=`. Replace it once the field is dropped.
              this.finishContentKindProbe(true);
              const count = data.metadata.get("count");
              this.count.set(count);
              if (!this.scrollSubscribed && data.entities.length && !this.results().length) {
                this.scrollSubscribed = true;
                this.scrollDispatcher.scrolled().pipe(
                  takeUntilDestroyed(this.destroyRef)
                ).subscribe(async () => {
                  if (this.results().length < count &&
                    this.isScrolledToBottom() && !this.isSubsequentLoading() && !this.searchBusy() && !this.searching) {
                    this.isSubsequentLoading.set(true);
                    this.page++;
                    this.execSearch(false, false);
                  }
                });
              }
              if (initial) {
                this.results.set(data.entities.map(hit => normalizePlayableHit(hit)));
              } else {
                this.results.update(v => v.concat(data.entities.map(hit => normalizePlayableHit(hit))));
              }
              this.isSubsequentLoading.set(false);
              if (subsequent && facetsFromResponse) {
                const newFacets: SearchResultsFacets = {
                  podcastName: facetsFromResponse.seriesName ?? facetsFromResponse.podcastName,
                  subjects: facetsFromResponse.subjects?.filter(x => !x.value.startsWith("_")),
                  lang: facetsFromResponse.lang,
                  contentKind: this.contentKindMode === "include" ? facetsFromResponse.contentKind : undefined
                };
                this.facets.set(newFacets);
                this.languageOptions.set(newFacets.lang ?? []);
                const subjectScopedTotal = facetCount ?? count;
                this.englishLanguageCount.set(englishFacetCount(subjectScopedTotal, this.languageOptions()));
              }
              this.isLoading.set(false);
            },
            error: (e) => {
              this.searching = false;
              if (this.recoverSearch(e)) {
                this.execSearch(initial, subsequent);
                return;
              }
              console.error(e);
              if (holdWhenBusy(e)) {
                return;
              }
              this.errorMessage.set("Something went wrong. Please try again.");
              this.isLoading.set(false);
            }
          });
    };

    if (subsequent) {
      this.oDataService.getEntitiesWithFacets<SearchResult>(
        new URL("/search", environment.api).toString(),
        {
          search: this.query(),
          filter: baseFilter,
          searchMode: 'any',
          queryType: 'simple',
          count: true,
          skip: 0,
          top: 0,
          facets: this.subjectFacets(),
          orderby: sort
        }).pipe(
          // #924: offer TV when only news-show episodes match.
          switchMap(data => (this.contentKindMode === "include"
            ? withNewsShowTvKind(this.oDataService, this.query(), baseFilter, data.facets)
            : of(data.facets)).pipe(map(facets => ({ ...data, facets })))),
          takeUntil(this.superseded),
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: facetData => this.withFilmlessShows(facetData.facets, baseFilter, facets => {
            // Omit before pending shows are applied. Tidying `#kind=` here would
            // replace the fragment while `#show=` is still pending and drop it.
            this.finishContentKindProbe(false);
            if (this.applyPendingFilters(facets)) {
              return;
            }
            const langFacets = facets.lang ?? [];
            const scopedTotal = facetData.metadata.get("count") ?? 0;
            // Default English (or any specific language) with 0 hits while other
            // language facets have episodes → widen to All before the results query.
            this.reconcileLanguageSelection(availableLanguageChipValues(scopedTotal, langFacets));
            runResults(facets, scopedTotal);
          }),
          error: (e) => {
            this.searching = false;
            if (this.recoverSearch(e)) {
              this.execSearch(initial, subsequent);
              return;
            }
            console.error(e);
            if (holdWhenBusy(e)) {
              return;
            }
            this.errorMessage.set("Something went wrong. Please try again.");
            this.isLoading.set(false);
          }
        });
      return;
    }

    runResults();
  }

  setSort(sort: string) {
    const query = this.siteService.getSiteData().query;
    const commands = query ? ['/subject', this.subjectName(), query] : ['/subject', this.subjectName()];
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
    this.router.navigate(commands, { queryParams: params, fragment: buildFilterFragment(this.filterParams()) ?? undefined });
  }

  search() {
    const terms = this.query() ? `${this.subjectName()} ${this.query()}` : this.subjectName();
    this.router.navigate(['/search', terms]);
  }

  editSubject() {
    const dialogRef = this.dialog.open<EditSubjectDialogComponent, EditSubjectDialogData, EditSubjectDialogResult>(EditSubjectDialogComponent, {
      data: { subjectName: this.subjectName() },
      disableClose: true,
      autoFocus: true,
      width: '90%'
    });
    dialogRef.afterClosed().subscribe(async result => {
      if (!result) {
        return;
      }
      if (result.updated) {
        let snackBarRef = this.snackBar.open("Subject updated", "Ok", { duration: 10000 });
      } else if (result.conflict) {
        let snackBarRef = this.snackBar.open(`Subject conflicts with '${result.conflict}'`, "Edit", { duration: 10000 });
        snackBarRef.onAction().subscribe(() => {
          const dialogRef = this.dialog.open<EditSubjectDialogComponent, EditSubjectDialogData, EditSubjectDialogResult>(EditSubjectDialogComponent, {
            data: { subjectName: result.conflict },
            disableClose: true,
            autoFocus: true,
            width: '90%'
          });
        });
      } else if (result.noChange) {
        let snackBarRef = this.snackBar.open("No change", "Ok", { duration: 3000 });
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

  /** A kind chip narrows films and news as well as episodes, so the count is not "episodes". */
  protected resultCountNoun = computed(() => {
    const noun = this.kinds().length > 0 ? "result" : "episode";
    const count = this.count();
    return count > 1 || count === 0 ? `${noun}s` : noun;
  });

  clearKinds(): void {
    if (this.kinds().length === 0) {
      return;
    }
    this.setKinds([]);
    this.page = 1;
    this.syncFilterUrl('push');
    this.execSearch(true, false);
  }

  toggleKind(value: string): void {
    const current = this.kinds();
    const next = current.includes(value)
      ? current.filter((kind) => kind !== value)
      : [...current, value];
    this.setKinds(next);
    this.page = 1;
    this.syncFilterUrl('push');
    this.execSearch(true, false);
  }

  clearPodcasts(): void {
    if (this.podcasts().length === 0) {
      return;
    }
    this.setPodcasts([]);
    this.page = 1;
    this.syncFilterUrl('push');
    this.refreshLanguageFacets({ reconcileSelection: true, thenSearch: true });
  }

  togglePodcast(value: string): void {
    const current = this.podcasts();
    const next = current.includes(value)
      ? current.filter((p) => p !== value)
      : [...current, value];
    this.setPodcasts(next);
    this.page = 1;
    this.syncFilterUrl('push');
    this.refreshLanguageFacets({ reconcileSelection: true, thenSearch: true });
  }

  /**
   * Clear filters keeps its meaning: every show, every language (`?lang=all`,
   * so a bookmark matches). From All the next language click is just that
   * language, the same fresh start as from the untouched default.
   */
  clearAllFilters(): void {
    this.setPodcasts([]);
    this.setKinds([]);
    this.setLanguageSelection([ALL_LANGUAGES_VALUE]);
    this.languageTouched = true;
    this.pruneRestoredLanguages = false;
    this.page = 1;
    this.syncFilterUrl('push');
    this.refreshLanguageFacets({ reconcileSelection: false, thenSearch: true });
  }

  /**
   * Re-fetch lang facets for the current subject (+ selected shows).
   * Podcast chips stay subject-wide; language chips shrink to the active show filter.
   * When the active language filter would exclude all episodes for the selected shows,
   * widen language to All (same helper as initial subject load).
   */
  private refreshLanguageFacets(options?: {
    reconcileSelection?: boolean;
    thenSearch?: boolean;
  }): void {
    if (!this.filter) {
      return;
    }
    this.supersededRefresh.next();
    if (options?.thenSearch) {
      // The results on screen are about to be replaced: drop whatever is still fetching them.
      this.superseded.next();
      this.searching = true;
      this.searchBusy.set(null);
      this.isSubsequentLoading.set(false);
    }
    this.oDataService.getEntitiesWithFacets<SearchResult>(
      new URL("/search", environment.api).toString(),
      {
        search: this.query(),
        filter: this.filter + this.showsClause(),
        searchMode: 'any',
        queryType: 'simple',
        count: true,
        skip: 0,
        top: 0,
        facets: ["lang,count:50,sort:count"],
        orderby: "release desc"
      }
    ).pipe(takeUntil(this.supersededRefresh), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: facetData => {
        const langFacets = facetData.facets.lang ?? [];
        this.languageOptions.set(langFacets);
        this.facets.update(current => ({ ...current, lang: langFacets }));
        const scopedTotal = facetData.metadata.get("count") ?? 0;
        this.englishLanguageCount.set(englishFacetCount(scopedTotal, langFacets));

        if (options?.reconcileSelection) {
          this.reconcileLanguageSelection(availableLanguageChipValues(scopedTotal, langFacets));
        }

        if (options?.thenSearch) {
          this.execSearch(true, false);
        }
      },
      error: e => {
        const filter = `${this.filter ?? ""}${this.podcastFilter}`;
        if (filter.includes("seriesName") && this.adoptLegacyField(e)) {
          this.execSearch(true, false);
          return;
        }
        console.error(e);
        if (options?.thenSearch) {
          this.execSearch(true, false);
        }
      }
    });
  }

  selectLanguage(value: string): void {
    this.languageTouched = true;
    this.applyLanguageSelection([value]);
  }

  /** First click on the untouched default picks just that language; later clicks add/remove. */
  toggleLanguage(value: string): void {
    const selected = nextLanguageChipValues(this.selectedLanguageValues(), value, this.languageTouched);
    this.languageTouched = true;
    this.applyLanguageSelection(selected);
  }

  /**
   * Fit the language selection to the chips on offer and keep the URL in step.
   * A selection restored from the URL first drops languages with no chip here
   * (once, on the first facets after restore). Then, if nothing selected has
   * episodes, widen to All.
   */
  private reconcileLanguageSelection(available: string[]): void {
    let changed = false;
    if (this.pruneRestoredLanguages) {
      this.pruneRestoredLanguages = false;
      const selected = this.selectedLanguageValues();
      const kept = selected.filter(value => value === ALL_LANGUAGES_VALUE || available.includes(value));
      if (kept.length !== selected.length) {
        this.setLanguageSelection(kept.length ? kept : [ALL_LANGUAGES_VALUE]);
        changed = true;
      }
    }
    const nextChips = reconcileLanguageChipsForPodcasts(this.languageSelection(), available);
    if (nextChips) {
      this.setLanguageSelection(nextChips);
      changed = true;
    }
    if (changed) {
      this.syncFilterUrl();
    }
  }

  private setLanguageSelection(selected: string[]): void {
    this.selectedLanguageValues.set(selected);
    this.languageSelection.set(selectionFromChipValues(selected));
  }

  private applyLanguageSelection(selected: string[]): void {
    this.pruneRestoredLanguages = false;
    this.setLanguageSelection(selected);
    this.page = 1;
    this.syncFilterUrl('push');
    this.execSearch(true, false);
  }

  languageDisplayName(code: string): string {
    return languageLabel(code, this.viewerLocale());
  }

  protected showLanguageSelector = computed(() =>
    shouldShowLanguageSelector(this.languageOptions(), this.languageSelection()));

  protected visibleLanguageOptions = computed(() =>
    displayedLanguageOptions(this.languageOptions(), this.languageSelection()));

  private adoptLegacyField(error: unknown): boolean {
    const next = nextLegacyNameLatch(this.legacyNames, error);
    if (next.retry) {
      this.legacyNames = true;
      this.podcastFilter = rewritePlayableSeriesField(this.podcastFilter, true);
      return true;
    }
    if (this.legacyNames && !next.legacyNames) {
      this.legacyNames = false;
      this.podcastFilter = rewritePlayableSeriesField(this.podcastFilter, false);
    }
    return false;
  }

  isScrolledToBottom(): boolean {
    const scrollPosition = window.scrollY + window.innerHeight;
    const threshold = document.documentElement.scrollHeight - this.infiniteScrollStrategy.getYThreshold(this.page);
    return scrollPosition >= threshold;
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

  /**
   * The selected Shows as a filter clause. #662: it also leaves films out, because a film's seriesName can be the
   * YouTube channel that uploaded it. Left off while the index lacks contentKind.
   */
  private showsClause(): string {
    return this.podcastFilter && this.contentKindMode === "include"
      ? `${this.podcastFilter} and ${NOT_FILM_FILTER}`
      : this.podcastFilter;
  }

  /**
   * #662: the subject-wide Shows chips never offer a film's YouTube uploader. When the subject has films, the show
   * facet comes from a facet-only search without films; if that fails, the facets are used as they are.
   */
  private withFilmlessShows(
    facets: SearchResultsFacets,
    filter: string,
    then: (facets: SearchResultsFacets) => void
  ): void {
    if (this.contentKindMode !== "include" || !hasFilms(facets)) {
      then(facets);
      return;
    }
    const field = playableSeriesField(this.legacyNames);
    showFacetWithoutFilms(this.oDataService, this.query(), filter, field)
      .pipe(takeUntil(this.superseded), takeUntilDestroyed(this.destroyRef))
      .subscribe(shows => then(shows ? withShowFacet(facets, field, shows) : facets));
  }

  private setPodcasts(next: string[]): void {
    this.podcasts.set(next);
    this.podcastFilter = next.length === 0
      ? ''
      : ` and search.in(${playableSeriesField(this.legacyNames)}, '${next.map((p) => p.replaceAll("'", "''")).join('£')}', '£')`;
  }

  /** Language chips and shows from `#lang=` / `#show=`; anything missing is the default. */
  private restoreFiltersFromUrl(filters: Params): void {
    const languages = decodeLanguageParam(filters[LANG_PARAM]);
    this.setLanguageSelection(languages ?? [ENGLISH_LANGUAGE_VALUE]);
    // A language state from the URL is a choice already made, so chips toggle.
    this.languageTouched = languages !== null;
    this.pruneRestoredLanguages = languages !== null;
    this.setPodcasts([]);
    this.setKinds([]);
    this.pendingShows = readParamList(filters, SHOW_PARAM);
    this.pendingKinds = readParamList(filters, KIND_PARAM);
  }

  /**
   * Applies shows and kinds restored from the URL against the subject-wide facets.
   * Show chips stay subject-wide; language facets are re-scoped to the shows.
   * Unknown shows and kinds are dropped and the URL tidied. A `#kind=` bookmark
   * is measured against the URL list even when contentKind is omitted, so the
   * fragment is replaced when no kind is applied. Returns true when it took
   * over loading the page.
   */
  private applyPendingFilters(facets: SearchResultsFacets): boolean {
    const requestedShows = this.pendingShows;
    const urlKinds = this.pendingKinds;
    const requestedKinds = this.contentKindMode === "include" ? urlKinds : [];
    if (requestedShows.length === 0 && urlKinds.length === 0) {
      return false;
    }
    this.pendingShows = [];
    this.pendingKinds = [];
    const showFacets = facets.seriesName ?? facets.podcastName;
    const shows = keepOffered(requestedShows, showFacets);
    const kinds = keepOffered(requestedKinds, facets.contentKind);
    this.facets.set({
      podcastName: showFacets,
      subjects: facets.subjects?.filter(x => !x.value.startsWith("_")),
      lang: facets.lang,
      contentKind: this.contentKindMode === "include" ? facets.contentKind : undefined
    });
    this.languageOptions.set(facets.lang ?? []);
    if (shows.length > 0) {
      this.setPodcasts(shows);
    }
    if (kinds.length > 0) {
      this.setKinds(kinds);
    }
    const dropped = shows.length !== requestedShows.length || kinds.length !== urlKinds.length;
    if (shows.length === 0 && kinds.length === 0) {
      if (dropped) {
        this.syncFilterUrl();
      }
      return false;
    }
    if (dropped) {
      this.syncFilterUrl();
    }
    this.refreshLanguageFacets({ reconcileSelection: true, thenSearch: true });
    return true;
  }

  private subjectFacets(): string[] {
    const facets = [
      `${playableSeriesField(this.legacyNames)},count:1000,sort:count`,
      "subjects,count:10,sort:count",
      "lang,count:50,sort:count"
    ];
    if (this.contentKindMode === "include") {
      facets.push("contentKind,count:10");
    }
    return facets;
  }

  /** Kind filter uses contentKind. Leave it off while that field is being dropped. */
  private requestedKindsFilter(): string {
    return this.contentKindMode === "include" ? this.kindsFilter : "";
  }

  /**
   * A successful response ends the one retry without contentKind.
   * The facet path tidies `#kind=` from applyPendingFilters, after pending shows
   * are applied. The results path already wrote the fragment, so replace it here.
   */
  private finishContentKindProbe(tidyUrl: boolean): void {
    if (this.contentKindMode !== "probing") {
      return;
    }
    this.contentKindMode = "omit";
    this.setKinds([]);
    if (tidyUrl) {
      this.syncFilterUrl();
    }
  }

  /**
   * A missing contentKind field is not a series-name miss. Drop the facet and the kind
   * filter and retry once. Only a later unknown-field response flips the series latch.
   */
  private recoverSearch(error: unknown): boolean {
    if (this.contentKindMode === "probing") {
      this.contentKindMode = "include";
      if (!isUnknownSearchFieldError(error)) {
        return false;
      }
      return this.adoptLegacyField(error);
    }
    if (this.contentKindMode === "include" && isUnknownContentKindField(error)) {
      this.contentKindMode = "probing";
      // Keep the URL list. Clearing it here leaves `#kind=` in the fragment after the probe.
      this.setKinds([]);
      return true;
    }
    return this.adoptLegacyField(error);
  }

  private filterParams(): Record<string, string | string[] | null> {
    return {
      [SHOW_PARAM]: this.podcasts(),
      [KIND_PARAM]: this.kinds(),
      [LANG_PARAM]: this.languageTouched ? encodeLanguageParam(this.selectedLanguageValues()) : null,
    };
  }

  private setKinds(next: string[]): void {
    this.kinds.set(next);
    this.kindsFilter = next.length === 0
      ? ""
      : ` and ${kindChipsFilter(next)}`;
  }

  /**
   * Mirror the filter chips into the URL fragment (path and query kept). A
   * user's filter change pushes a history entry so Back/Forward step through
   * selections (populatePage restores each from its fragment); restoring or
   * tidying the URL replaces. Unchanged state writes nothing.
   */
  private syncFilterUrl(history: FragmentHistory = 'replace'): void {
    const fragment = buildFilterFragment(this.filterParams());
    const key = routeStateKey(this.routeParams, this.routeQueryParams, fragment);
    if (key === this.routeKey) {
      return;
    }
    this.routeKey = key;
    writeUrlFragment(this.router, this.route, this.location, fragment, history);
  }
}
