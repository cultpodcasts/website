import { SearchResult } from '../search-result.interface';
import { SearchEngine } from '../search-engine.enum';
import { cssUrl } from '../css-url';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { combineLatest } from 'rxjs';
import { EditEpisodeDialogComponent } from '../edit-episode-dialog/edit-episode-dialog.component';
import { SiteService } from '../site.service';
import { ODataService } from '../odata.service';
import { environment } from './../../environments/environment';
import { PostEpisodeDialogComponent } from '../post-episode-dialog/post-episode-dialog.component';
import { PostEpisodeDialogData } from '../post-episode-dialog-data.interface';
import { EpisodeLinksComponent } from "../episode-links/episode-links.component";
import { BookmarkComponent } from "../bookmark/bookmark.component";
import { EpisodeRailComponent } from '../episode-rail/episode-rail.component';
import { SubjectChipComponent } from '../subject-chip/subject-chip.component';
import { ContentKindBadgeComponent } from '../content-kind-badge/content-kind-badge.component';
import { EditEpisodeDialogResponse } from '../edit-episode-dialog-response.interface';
import { episodeEditResultMessage } from '../social-retract-result';
import { PostEpisodeDialogResponse } from '../post-episode-dialog-response.interface';
import { EpisodePublishResponseSnackbarComponent } from '../episode-publish-response-snackbar/episode-publish-response-snackbar.component';
import { SearchDescriptionPipe } from '../search-description.pipe';
import { displayCatalogName } from '../display-catalog-name';
import { releaseDateLabel } from '../release-label';
import { SearchDisplayEpisode, episodeImageUrl } from '../search-result-links';
import { QueueButtonComponent } from '../queue-button/queue-button.component';
import { canPlayEpisode, playActionLabel, startEpisodePlayback } from '../episode-embed';
import { PlayerService } from '../player.service';
import { languageFlagBadgeForEpisode } from '../language-flag';
import { Component, DestroyRef, ElementRef, inject, ChangeDetectionStrategy, signal, computed, effect, PLATFORM_ID, input, output, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { isPlatformBrowser } from '@angular/common';
import { catalogueParentLink } from '../catalogue-links';
import { contentKindEquals, isUnknownSeriesNameField, normalizePlayableHit, podcastNameEquals, seriesNameEquals } from '../playable-search-hit';
import { contentKindIcon } from '../content-kind-label';
import { ViewerLocaleService } from '../viewer-locale';
import { alsoKnownAs as alsoKnownAsLabel } from '../also-known-as';
import { FilmYouTubeAlternatesComponent } from '../film-youtube-alternates/film-youtube-alternates.component';
import { HeroDescriptionComponent } from '../hero-description/hero-description.component';
import { HeroCurationService } from '../hero-curation.service';
import { HeroPromoteButtonComponent } from '../hero-promote-button/hero-promote-button.component';
import { isWithinHeroWeek } from '../hero-slides';

interface SubjectRail {
  subject: string;
  episodes: SearchResult[];
}

const RELATED_RAIL_SIZE = 12;
const MAX_SUBJECT_RAILS = 4;

/** 16:9 floor for the stacked art band. Keep in sync with --episode-band-aspect in the Sass. */
export const EPISODE_BAND_MIN_ASPECT = 16 / 9;

/**
 * Shared playable detail billboard + related rails.
 * Kind policy (parent rail, aria copy, OData kind filter, actions label) comes from leaf inputs — no contentKind forks.
 */
@Component({
  selector: 'app-playable-detail-shell',
  imports: [
    MatButtonModule,
    MatMenuModule,
    MatIconModule,
    RouterLink,
    EpisodeLinksComponent,
    BookmarkComponent,
    EpisodeRailComponent,
    SubjectChipComponent,
    ContentKindBadgeComponent,
    QueueButtonComponent,
    SearchDescriptionPipe,
    FilmYouTubeAlternatesComponent,
    HeroDescriptionComponent,
    HeroPromoteButtonComponent
  ],
  templateUrl: './playable-detail-shell.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './playable-detail-shell.component.sass',
  host: { ngSkipHydration: 'true' }
})
export class PlayableDetailShellComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly viewerLocale = inject(ViewerLocaleService).locale;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthServiceWrapper);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly siteService = inject(SiteService);
  private readonly oDataService = inject(ODataService);
  protected readonly playerService = inject(PlayerService);
  private readonly heroCuration = inject(HeroCurationService);

  readonly playable = input.required<SearchResult>();
  /** Parent "More from" rail + hero pill. False for Film (no parent). */
  readonly includeParentRail = input(true);
  /** Accessible name for the parent "More from" rail. */
  readonly moreFromAriaLabel = input('More from this podcast');
  /** Optional contentKind filter for More-from OData (News / TV). */
  readonly moreFromKindFilter = input<string | undefined>(undefined);
  readonly actionsAriaLabel = input('Episode actions');
  readonly editMenuLabel = input('Edit Episode');
  readonly postMenuLabel = input('Post Episode');
  /** Curators get the hero star (website#766). On for the TV, film and news pages. */
  readonly heroPromotable = input(false);

  /**
   * When true, curator Edit emits `curatorEdit` instead of opening the podcast editor.
   * Kind pages bind this on the leaf; podcast facade forwards when set.
   */
  readonly emitCuratorEdit = input(false);

  readonly curatorEdit = output<string>();

  podcastName = signal("");
  protected readonly showName = computed(() => this.playable()?.podcastName || this.podcastName());
  protected readonly parentLink = computed(() => {
    if (!this.includeParentRail()) {
      return null;
    }
    const ep = this.playable();
    return catalogueParentLink(ep) ?? (this.podcastName() ? ["/podcast", this.podcastName()] : null);
  });
  /** News / TV / film only — empty podcast host must not sit in the series flex row. */
  protected readonly showsKindBadge = computed(() => contentKindIcon(this.playable()?.contentKind) != null);
  /** D1 hits carry the full description: homepage clamp + expander. Azure / missing engine: unchanged (#702). */
  protected readonly descriptionClamped = computed(() => this.playable().searchEngine === SearchEngine.D1);
  protected readonly displayCatalogName = displayCatalogName;
  protected readonly authRoles = toSignal(this.auth.roles, { initialValue: [] as string[] });

  /** Curated hero ids; null until read, so the star never renders in the wrong state. */
  private readonly curatedIds = signal<string[] | null>(null);
  private readonly curatedUpdatedAt = signal<Date | null>(null);
  private curationRequested = false;
  private readonly canCurateHero = computed(() => this.heroPromotable() && this.authRoles().includes('Curator'));
  /** The episodes page's rule (RPP#1727): inside the homepage's week, or already curated so it can be removed. */
  protected readonly showHeroPromote = computed(() => {
    const curated = this.curatedIds();
    return this.canCurateHero() && curated != null &&
      (curated.includes(this.playable().id) || isWithinHeroWeek(this.playable().release));
  });
  protected readonly heroPromoted = computed(() => this.curatedIds()?.includes(this.playable().id) ?? false);

  protected readonly canPlay = computed(() => canPlayEpisode(this.playable()));
  protected readonly playLabel = computed(() => playActionLabel(this.playable()));

  protected readonly duration = computed(() => {
    const cleaned = (this.playable().duration ?? '').split('.')[0];
    return cleaned.startsWith('0') ? cleaned.substring(1) : cleaned;
  });

  protected readonly releaseLabel = computed(() =>
    releaseDateLabel(this.playable().release, this.playable().releaseYearOnly)
  );

  /** RedditPodcastPoster#1431: a film's other titles under the hero title, or null when it has none. */
  protected readonly alsoKnownAs = computed(() => alsoKnownAsLabel(this.playable().alternativeTitles));
  protected readonly alsoKnownAsExpanded = signal(false);

  protected toggleAlsoKnownAs(): void {
    this.alsoKnownAsExpanded.update(open => !open);
  }

  protected readonly backdropUrl = computed(() =>
    episodeImageUrl(this.playable())?.toString()
  );

  /** Quoted CSS `url("…")` so art URLs with brackets (France TV thumbnails) still paint. */
  protected readonly backdropCss = computed(() => cssUrl(this.backdropUrl()));

  protected readonly backdropAspect = signal<number | undefined>(undefined);
  protected readonly backdropKenBurns = signal(false);

  /** Art narrower than 16:9 (square, 4:3, portrait): stacked band is capped and smear-filled. #752 */
  protected readonly isBoxyArt = computed(() => {
    const aspect = this.backdropAspect();
    return aspect != null && aspect < EPISODE_BAND_MIN_ASPECT;
  });

  protected readonly visibleSubjects = computed(() =>
    (this.playable().subjects ?? []).filter((s) => !s.startsWith('_'))
  );

  protected readonly languageFlag = computed(() =>
    languageFlagBadgeForEpisode(this.playable(), this.viewerLocale())
  );

  protected readonly morePodcastEpisodes = signal<SearchResult[]>([]);
  protected readonly subjectRails = signal<SubjectRail[]>([]);
  protected readonly relatedLoading = signal<boolean>(false);

  private lastRelatedKey: string | undefined;
  private lastAkaPlayableId: string | undefined;
  private readonly platformId = inject(PLATFORM_ID);
  private readonly billboardRef = viewChild<ElementRef<HTMLElement>>('billboard');
  private readonly heroRef = viewChild<ElementRef<HTMLElement>>('hero');
  /**
   * Expanded description on the bottom-anchored wide billboard (HERO-DSC-005, as on the homepage):
   * the hero's top stays where it was and the hero grows down. Null: normal CSS layout.
   */
  protected readonly heroTopLockPx = signal<number | null>(null);
  /** True while the description is expanded (class + billboard growth). */
  protected readonly descExpanded = signal(false);
  /**
   * Expanded, lock the billboard at its collapsed height (matching homepage HERO-DSC-002)
   * so `.episode-backdrop` (inset: 0) never resizes, zooms or re-crops the artwork.
   */
  protected readonly billboardLockPx = signal<number | null>(null);
  private resizeFrame = 0;
  private backdropAspectToken = 0;
  private motionQuery: MediaQueryList | undefined;
  private gpuQuery: MediaQueryList | undefined;
  private reduceMotion = false;
  private saveGpu = false;

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.gpuQuery = window.matchMedia(
        '(max-width: 899.98px), (hover: none) and (pointer: coarse)'
      );
      this.syncMotionFlags();
      this.motionQuery.addEventListener('change', this.onMotionQueryChange);
      this.gpuQuery.addEventListener('change', this.onMotionQueryChange);
      window.addEventListener('resize', this.onResize, { passive: true });
      this.destroyRef.onDestroy(() => {
        window.removeEventListener('resize', this.onResize);
        if (this.resizeFrame) {
          cancelAnimationFrame(this.resizeFrame);
        }
        this.motionQuery?.removeEventListener('change', this.onMotionQueryChange);
        this.gpuQuery?.removeEventListener('change', this.onMotionQueryChange);
      });
    }

    effect(() => {
      this.loadBackdropAspect(this.backdropUrl());
    });

    effect(() => {
      if (this.canCurateHero() && !this.curationRequested) {
        this.curationRequested = true;
        void this.fetchHeroCuration();
      }
    });

    effect(() => {
      const id = this.playable().id;
      if (id === this.lastAkaPlayableId) {
        return;
      }
      this.lastAkaPlayableId = id;
      this.alsoKnownAsExpanded.set(false);
    });

    effect(() => {
      const ep = this.playable();
      const podcast = ep.podcastName || this.podcastName();
      // Re-read kind policy so leaf input changes retarget related loads.
      const includeParent = this.includeParentRail();
      const kindFilter = this.moreFromKindFilter();
      if (!podcast) {
        return;
      }
      const key = `${podcast}::${ep.id}::${includeParent}::${kindFilter ?? ''}`;
      if (key === this.lastRelatedKey) {
        return;
      }
      this.lastRelatedKey = key;
      this.loadRelated(ep, podcast);
    });

    this.populatePage();
  }

  private async fetchHeroCuration(): Promise<void> {
    const curation = await this.heroCuration.getHeroCuration();
    this.curatedIds.set(curation.episodeIds);
    this.curatedUpdatedAt.set(curation.updatedAt);
  }

  protected async toggleHeroPromote(): Promise<void> {
    const previous = this.curatedIds();
    if (previous == null || !this.showHeroPromote()) {
      return;
    }
    const id = this.playable().id;
    const previousUpdatedAt = this.curatedUpdatedAt();
    this.curatedIds.set(previous.includes(id) ? previous.filter((other) => other !== id) : [id, ...previous]);
    try {
      const saved = await this.heroCuration.toggleEpisode(id, previous, previousUpdatedAt);
      this.curatedIds.set(saved.episodeIds);
      this.curatedUpdatedAt.set(saved.updatedAt);
    } catch {
      this.curatedIds.set(previous);
      this.curatedUpdatedAt.set(previousUpdatedAt);
    }
  }

  private readonly onMotionQueryChange = () => {
    this.syncMotionFlags();
    this.backdropKenBurns.set(!!this.backdropUrl() && this.kenBurnsAllowed());
  };

  private syncMotionFlags(): void {
    this.reduceMotion = !!this.motionQuery?.matches;
    this.saveGpu = !!this.gpuQuery?.matches;
  }

  private kenBurnsAllowed(): boolean {
    return !this.reduceMotion && !this.saveGpu;
  }

  private loadBackdropAspect(url: string | undefined): void {
    const token = ++this.backdropAspectToken;
    this.backdropAspect.set(undefined);
    this.backdropKenBurns.set(false);
    if (!url || !isPlatformBrowser(this.platformId)) {
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    const apply = () => {
      if (token !== this.backdropAspectToken) {
        return;
      }
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        this.backdropAspect.set(img.naturalWidth / img.naturalHeight);
      }
      this.backdropKenBurns.set(this.kenBurnsAllowed());
    };
    img.onload = apply;
    img.onerror = () => {
      if (token === this.backdropAspectToken) {
        this.backdropAspect.set(undefined);
        this.backdropKenBurns.set(this.kenBurnsAllowed());
      }
    };
    img.src = url;
    if (img.complete) {
      apply();
    }
  }

  private populatePage() {
    combineLatest(
      [this.route.params, this.route.queryParams],
      (params: Params, queryParams: Params) => ({ params, queryParams })
    ).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((res: { params: Params; queryParams: Params }) => {
      const { params } = res;
      this.podcastName.set(params["podcastName"] ?? params["slug"] ?? "");
      this.siteService.setQuery(null);
      // Podcast-scoped search only on /podcast/ routes. News / TV pages (`slug`) use normal site search.
      this.siteService.setPodcast(params["podcastName"] ? this.podcastName() : null);
      this.siteService.setSubject(null);
    });
  }

  private loadMoreFromShow(episode: SearchResult, podcastName: string, field: "seriesName" | "podcastName"): void {
    const nameFilter = field === "seriesName" ? seriesNameEquals(podcastName) : podcastNameEquals(podcastName);
    const kind = this.moreFromKindFilter();
    const kindFilter = kind ? `${contentKindEquals(kind)} and ` : "";
    this.oDataService.getEntities<SearchResult>(
      new URL("/search", environment.api).toString(),
      {
        search: "",
        filter: `${kindFilter}${nameFilter} and id ne '${episode.id}'`,
        searchMode: 'any',
        queryType: 'simple',
        count: false,
        skip: 0,
        top: RELATED_RAIL_SIZE,
        facets: [],
        orderby: "release desc"
      }
    ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (data) => this.morePodcastEpisodes.set(
        data.entities
          .filter((e) => e.id !== episode.id)
          .map((hit) => normalizePlayableHit(hit))
      ),
      error: (error) => {
        if (field === "seriesName" && isUnknownSeriesNameField(error)) {
          this.loadMoreFromShow(episode, podcastName, "podcastName");
          return;
        }
        this.morePodcastEpisodes.set([]);
      }
    });
  }

  private loadRelated(episode: SearchResult, podcastName: string): void {
    this.relatedLoading.set(true);
    this.morePodcastEpisodes.set([]);
    this.subjectRails.set([]);

    const escape = (value: string) => value.replaceAll("'", "''");
    if (this.includeParentRail()) {
      this.loadMoreFromShow(episode, podcastName, "seriesName");
    }

    const subjects = this.visibleSubjects().slice(0, MAX_SUBJECT_RAILS);
    if (subjects.length === 0) {
      this.relatedLoading.set(false);
      return;
    }

    const found: SubjectRail[] = [];
    let remaining = subjects.length;
    subjects.forEach((subject) => {
      this.oDataService.getEntities<SearchResult>(
        new URL("/search", environment.api).toString(),
        {
          search: "",
          filter: `subjects/any(s: s eq '${escape(subject)}') and id ne '${episode.id}'`,
          searchMode: 'any',
          queryType: 'simple',
          count: false,
          skip: 0,
          top: RELATED_RAIL_SIZE,
          facets: [],
          orderby: "release desc"
        }
      ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (data) => {
          const episodes = data.entities
            .filter((e) => e.id !== episode.id)
            .map((hit) => normalizePlayableHit(hit));
          if (episodes.length > 0) {
            found.push({ subject, episodes });
          }
        },
        error: () => { /* Skip this rail on failure — the rest can still render. */ },
        complete: () => {
          remaining--;
          if (remaining === 0) {
            const ordered = subjects
              .map((s) => found.find((r) => r.subject === s))
              .filter((r): r is SubjectRail => !!r);
            this.subjectRails.set(ordered);
            this.relatedLoading.set(false);
          }
        }
      });
    });
  }

  play(item?: SearchDisplayEpisode): void {
    const hit = item ?? this.playable();
    if (hit) {
      startEpisodePlayback(hit, (track) => this.playerService.play(track));
    }
  }

  protected readonly playingEpisodeId = computed(() => this.playerService.episode()?.id);

  edit(podcastName: string, episodeId: string) {
    if (this.emitCuratorEdit()) {
      this.curatorEdit.emit(episodeId);
      return;
    }

    const dialogRef = this.dialog.open<EditEpisodeDialogComponent, any, EditEpisodeDialogResponse>(EditEpisodeDialogComponent, {
      data: { episodeId: episodeId, podcastIdentifier: podcastName },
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

  post() {
    const hit = this.playable();
    const episodeId = hit.id;
    const dialogRef = this.dialog
      .open<PostEpisodeDialogComponent, PostEpisodeDialogData, PostEpisodeDialogResponse>(PostEpisodeDialogComponent, {
        data: { episodeId, contentKind: hit.contentKind },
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

  /**
   * Called before the description's new state renders. Expanding on the bottom-anchored wide
   * billboard: pin the hero at its collapsed top (flex-start + margin-top) so it grows down, not up.
   */
  protected onDescExpandedChange(expanded: boolean): void {
    this.descExpanded.set(expanded);
    if (expanded) {
      const billboard = this.billboardRef()?.nativeElement;
      const hero = this.heroRef()?.nativeElement;
      if (isPlatformBrowser(this.platformId) && billboard && hero) {
        const lockedH = billboard.getBoundingClientRect().height;
        this.billboardLockPx.set(lockedH > 0 ? lockedH : null);
        this.heroTopLockPx.set(this.measureHeroTopLock());
      } else {
        this.billboardLockPx.set(null);
        this.heroTopLockPx.set(null);
      }
    } else {
      this.billboardLockPx.set(null);
      this.heroTopLockPx.set(null);
      this.clearExpandDomLocks();
    }
  }

  private clearExpandDomLocks(): void {
    const billboard = this.billboardRef()?.nativeElement;
    const hero = this.heroRef()?.nativeElement;
    billboard?.style.removeProperty('height');
    billboard?.style.removeProperty('align-items');
    hero?.style.removeProperty('margin-top');
  }

  private isBottomAnchored(billboard: HTMLElement): boolean {
    // Writes behind the [style.align-items] binding; safe only because the value is restored before returning.
    const pinned = billboard.style.alignItems;
    billboard.style.alignItems = '';
    const anchored = getComputedStyle(billboard).alignItems === 'flex-end';
    billboard.style.alignItems = pinned;
    return anchored;
  }

  /**
   * The hero's current top inside the billboard's content box, when the billboard is
   * bottom-anchored (its own CSS `align-items: flex-end`, ignoring the pin). Null otherwise
   * (stacked layouts are top-anchored already) or off the browser.
   */
  private measureHeroTopLock(): number | null {
    const billboard = this.billboardRef()?.nativeElement;
    const hero = this.heroRef()?.nativeElement;
    if (!isPlatformBrowser(this.platformId) || !billboard || !hero) {
      return null;
    }
    if (!this.isBottomAnchored(billboard)) {
      return null;
    }
    const style = getComputedStyle(billboard);
    const px = (value: string) => Number.parseFloat(value) || 0;
    const top = hero.getBoundingClientRect().top - billboard.getBoundingClientRect().top;
    return Math.max(0, top - px(style.paddingTop) - px(style.borderTopWidth));
  }

  /**
   * Resize while expanded (HERO-DSC-005): keep the billboard height and top pin while still
   * wide bottom-anchored; drop the pin and height lock if the viewport stacks the billboard.
   */
  private readonly onResize = (): void => {
    if (!this.descExpanded() || this.resizeFrame) {
      return;
    }
    this.resizeFrame = requestAnimationFrame(() => {
      this.resizeFrame = 0;
      const billboard = this.billboardRef()?.nativeElement;
      if (!this.descExpanded() || !billboard) {
        return;
      }
      if (!this.isBottomAnchored(billboard)) {
        this.heroTopLockPx.set(null);
        this.billboardLockPx.set(null);
      } else if (this.heroTopLockPx() == null) {
        this.heroTopLockPx.set(this.measureHeroTopLock());
      }
    });
  };
}
