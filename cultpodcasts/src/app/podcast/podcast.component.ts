import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, Inject, inject, PendingTasks, PLATFORM_ID, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PodcastApiComponent } from '../podcast-api/podcast-api.component';
import { GuidService } from '../guid.service';
import { SeoService } from '../seo.service';
import { EpisodeService } from '../episode.service';
import { isPlatformServer } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { IPageDetails } from '../page-details.interface';
import { SearchResult } from '../search-result.interface';
import { PodcastEpisodeComponent } from '../podcast-episode/podcast-episode.component';
import { SiteLoadingComponent } from '../site-loading/site-loading.component';
import { EpisodeLoadingSkeletonComponent } from '../episode-loading-skeleton/episode-loading-skeleton.component';
import { pageDetailsFromSearchEpisode, withEpisodeShareImage, withoutRemovedShareImage } from '../episode-seo';
import { episodeIdFromRouteQuery } from '../playable-route';
import { LoadErrorComponent } from '../load-recovery/load-error.component';

@Component({
  selector: 'app-podcast',
  templateUrl: './podcast.component.html',
  styleUrls: ['./podcast.component.sass'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadErrorComponent,
    PodcastApiComponent,
    PodcastEpisodeComponent,
    SiteLoadingComponent,
    EpisodeLoadingSkeletonComponent,
    MatButtonModule,
    RouterLink
  ]
})

export class PodcastComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  /** Zoneless SSR: keep the render unstable until episode OG meta is written. */
  private readonly pendingTasks = inject(PendingTasks);

  podcastName: string = "";
  isServer: boolean;
  protected episode = signal<SearchResult | undefined>(undefined);
  protected isEpisode = signal<boolean>(false);
  protected isLoading = signal<boolean>(true);
  /** Client-only after hydration — keep SSR loading shell as site-loading alone. */
  protected readonly showEpisodeSkeleton = signal(false);

  constructor(
    private seoService: SeoService,
    private guidService: GuidService,
    private episodeService: EpisodeService,
    @Inject(PLATFORM_ID) platformId: any) {
    this.isServer = isPlatformServer(platformId);
    // Align the @if (isEpisode) branch with SSR before the first template pass.
    // Starting at false made the client claim app-podcast-api against an SSR
    // loading shell and blew up AppComponent hydration (TypeError on 'd'/hasAttribute).
    this.applyRouteParams(this.route.snapshot.params);

    if (!this.isServer) {
      afterNextRender(() => this.showEpisodeSkeleton.set(true));
    }
  }

  ngOnInit() {
    this.populateTags();
  }

  private applyRouteParams(params: Record<string, string | undefined>): void {
    this.podcastName = params["podcastName"] ?? "";
    const episodeUuid = episodeIdFromRouteQuery(this.guidService, params["query"] ?? "");
    this.isEpisode.set(episodeUuid != "");
    this.episode.set(undefined);
    this.isLoading.set(true);
  }

  populateTags() {
    this.route.params.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(async params => {
      this.applyRouteParams(params);
      let pageDetails: IPageDetails = { title: this.podcastName };
      const episodeUuid = episodeIdFromRouteQuery(this.guidService, params["query"] ?? "");
      const isEpisode = episodeUuid != "";
      if (isEpisode) {
        if (this.isServer) {
          // SSR: SEO tags only — do not SSR episode body (avoids hydration mismatch with client).
          // Prefer shortener page-details (branded /og-image when present). When KV has no image
          // (streaming-only episodes often omit share art), fall back to search art like the hero.
          // PendingTasks is required under zoneless CD — a bare void async IIFE does not block
          // ApplicationRef stability, so crawlers would get AddRequiredMetaTags' sq-image fallback.
          this.pendingTasks.run(async () => {
            let hadKvPageDetails = false;
            try {
              const episodePageDetails = await this.episodeService.getEpisodeDetailsFromKvViaApi(
                episodeUuid,
                this.podcastName
              ); // pragma: allowlist secret
              if (episodePageDetails) {
                pageDetails = episodePageDetails;
                hadKvPageDetails = true;
              }
            } catch (e) {
              console.error(JSON.stringify(e));
            }
            let episode: SearchResult | undefined;
            try {
              episode = await this.resolvePlayable(episodeUuid);
            } catch (e) {
              console.error(JSON.stringify(e));
            }
            pageDetails = withoutRemovedShareImage(pageDetails, episode);
            if (!pageDetails.image) {
              pageDetails = hadKvPageDetails
                ? withEpisodeShareImage(pageDetails, episode)
                : episode
                  ? pageDetailsFromSearchEpisode(this.podcastName, episode)
                  : pageDetails;
            }
            this.seoService.AddMetaTags(pageDetails);
            // Stay in loading on server so we don't emit a "not found" shell for hydration.
            this.isLoading.set(true);
          });
        } else {
          this.resolvePlayable(episodeUuid)
            .then(episode => {
              this.episode.set(episode);
              if (episode) {
                pageDetails = pageDetailsFromSearchEpisode(this.podcastName, episode);
              }
            })
            .catch(e => {
              console.error(e);
            })
            .finally(() => {
              this.seoService.AddMetaTags(pageDetails);
              this.isLoading.set(false);
            });
        }
      } else {
        this.seoService.AddMetaTags(pageDetails);
        this.isLoading.set(false);
      }
    });
  }

  private async resolvePlayable(episodeId: string) {
    const byName = await this.episodeService.GetEpisodeDetailsFromApi(episodeId, this.podcastName);
    return byName ?? await this.episodeService.getPlayableById(episodeId);
  }
}
