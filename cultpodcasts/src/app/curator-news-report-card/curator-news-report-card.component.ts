import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { Router, RouterLink } from '@angular/router';
import { ApiEpisode } from '../api-episode.interface';
import { reviewParentLink, reviewPlayableLink } from '../catalogue-links';
import { catalogueParentEditLabel, catalogueParentEditTarget } from '../catalogue-parent-edit-dialog';
import { EditCatalogueParentDialogData } from '../catalogue-parent-edit-dialog-data';
import { playableCuratorActionLabel } from '../content-kind-label';
import { CuratorPlayableCardBodyComponent } from '../curator-playable-card-body/curator-playable-card-body.component';
import { curatorCardDuration } from '../curator-playable-card-meta';
import { EpisodeImageComponent } from '../episode-image/episode-image.component';
import { HeroPromoteButtonComponent } from '../hero-promote-button/hero-promote-button.component';
import { languageFlagBadgeForEpisode } from '../language-flag';
import { ViewerLocaleService } from '../viewer-locale';
import { knownRelease, releaseYearLabel } from '../release-label';

@Component({
  selector: 'app-curator-news-report-card',
  imports: [
    MatCardModule,
    MatButtonModule,
    MatMenuModule,
    MatIconModule,
    RouterLink,
    DatePipe,
    EpisodeImageComponent,
    HeroPromoteButtonComponent,
    CuratorPlayableCardBodyComponent,
  ],
  templateUrl: './curator-news-report-card.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CuratorNewsReportCardComponent {
  /** Hides the 0001-01-01 search default of a playable with no release (RPP #1418). */
  protected readonly knownRelease = knownRelease;
  protected readonly releaseYear = releaseYearLabel;
  private readonly router = inject(Router);
  private readonly locale = inject(ViewerLocaleService).locale;

  readonly episode = input.required<ApiEpisode>();
  readonly showPromote = input(false);
  readonly promoted = input(false);
  readonly titleAsLink = input(true);
  readonly showDeleteEpisode = input(false);
  /** Review list only. Outgoing and the public item page leave this off. */
  readonly showIndexNewsOrg = input(false);
  /** Review list only: shows a checkbox that ticks this report for the bulk Move to show (RPP #1945). */
  readonly showSelect = input(false);
  readonly selected = input(false);
  readonly selectDisabled = input(false);
  readonly authRoles = input<readonly string[]>([]);
  readonly updating = input(false);
  readonly loadingSubjectName = input<string | null>(null);
  readonly loadingGuestName = input<string | null>(null);
  readonly loadingIgnored = input(false);
  readonly loadingRemoved = input(false);
  readonly loadingTweeted = input(false);
  readonly loadingBluesky = input(false);
  readonly statusActionLoading = input(false);

  readonly edit = output<ApiEpisode>();
  readonly selectToggle = output<ApiEpisode>();
  readonly post = output<ApiEpisode>();
  /** Opens the parent (news outlet / TV show) editor, like Edit Podcast on a podcast episode card. */
  readonly editParent = output<EditCatalogueParentDialogData>();
  /** News organisation name to index (POST /newsorganisation/index/{name}). */
  readonly indexNewsOrg = output<string>();
  readonly deleteEpisode = output<{ episodeId: string }>();
  readonly promoteToggle = output<ApiEpisode>();
  readonly removeSubject = output<{ episode: ApiEpisode; subject: string }>();
  readonly removeGuest = output<{ episode: ApiEpisode; guestName: string }>();
  readonly addSuggestedGuest = output<{ episode: ApiEpisode; name: string }>();
  readonly toggleIgnored = output<ApiEpisode>();
  readonly toggleRemoved = output<ApiEpisode>();
  readonly toggleTweeted = output<ApiEpisode>();
  readonly toggleBluesky = output<ApiEpisode>();

  protected readonly duration = computed(() => curatorCardDuration(this.episode().duration));
  protected readonly languageBadge = computed(() =>
    languageFlagBadgeForEpisode(this.episode(), this.locale())
  );
  protected readonly editLabel = computed(() =>
    playableCuratorActionLabel(this.episode().contentKind, 'Edit')
  );
  protected readonly postLabel = computed(() =>
    playableCuratorActionLabel(this.episode().contentKind, 'Post')
  );
  protected readonly deleteLabel = computed(() =>
    playableCuratorActionLabel(this.episode().contentKind, 'Delete')
  );
  protected readonly isAdmin = computed(() => this.authRoles().includes('Admin'));
  protected readonly isCurator = computed(() => this.authRoles().includes('Curator'));
  protected readonly parentEditTarget = computed(() => catalogueParentEditTarget(this.episode()));
  protected readonly parentEditLabel = computed(() => {
    const target = this.parentEditTarget();
    return target ? catalogueParentEditLabel(target.hub) : '';
  });
  protected readonly titleLink = computed(() => {
    const link = reviewPlayableLink(this.episode());
    return typeof link === 'string' ? this.router.parseUrl(link) : link;
  });
  protected readonly parentLink = computed(() => reviewParentLink(this.episode()));
}
