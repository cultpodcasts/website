import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { canEmbedEpisode, canPlayEpisode, playActionLabel, startEpisodePlayback } from '../episode-embed';
import { languageFlagBadgeForEpisode, LanguageFlagBadge } from '../language-flag';
import { SearchDisplayEpisode, episodeArtAspect, episodeImageUrl } from '../search-result-links';
import { displayCatalogName } from '../display-catalog-name';
import { parentCommands, playableCommands } from '../playable-card-link';
import { releaseDateLabel } from '../release-label';
import { pickCardSubject } from '../card-subject';
import { SubjectChipComponent } from '../subject-chip/subject-chip.component';
import { PlayerService } from '../player.service';
import { ViewerLocaleService } from '../viewer-locale';

@Component({
  selector: 'app-episode-poster',
  imports: [RouterLink, MatIconModule, SubjectChipComponent],
  templateUrl: './episode-poster.component.html',
  styleUrl: './episode-poster.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'episode-poster',
    '[class.episode-poster--playing]': 'playing()',
    '[class.episode-poster--wide]': 'artAspect() === "wide"',
    '[class.episode-poster--square]': 'artAspect() === "square"',
  },
})
export class EpisodePosterComponent {
  private readonly playerService = inject(PlayerService);
  private readonly viewerLocale = inject(ViewerLocaleService).locale;

  readonly episode = input.required<SearchDisplayEpisode>();
  readonly playing = input(false);
  /** Show podcast name under the title (hide on podcast pages). */
  readonly showShow = input(true);
  /**
   * Show the publication date on the action row (before duration). Off by default:
   * date-grouped rails already state it in their heading.
   */
  readonly showRelease = input(false);
  /** Search titles may contain highlight markup. */
  readonly titleAsHtml = input(false);
  /** When set, replaces the podcast episode URL. */
  readonly titleLink = input<readonly string[] | undefined>(undefined);
  /** Material icon before the parent name for TV, news and film cards (contentKindIcon). */
  readonly kindIcon = input<string | undefined>(undefined);
  /**
   * Byline text when there is no parent to link to (a film has none): shown as plain text with
   * kindIcon. Ignored when the card has a parent link.
   */
  readonly kindLabel = input<string | undefined>(undefined);
  /**
   * An outside page the title, and the artwork when nothing plays, open in a new tab instead of a site
   * route. For items with no page of their own (film trailers). Takes precedence over titleLink.
   * Only http and https are used; any other value falls through to the in-site link.
   */
  readonly externalHref = input<string | undefined>(undefined);
  /** http(s) only. Non-http(s) values are ignored so the in-site link is used. */
  protected readonly safeExternalHref = computed(() => safeHttpHref(this.externalHref()));
  /** undefined keeps the podcast parent. null hides the parent line. */
  readonly showLink = input<readonly string[] | null | undefined>(undefined);
  protected readonly playableLink = computed(() => this.titleLink() ?? playableCommands(this.episode()));
  protected readonly parentLink = computed(() => {
    const show = this.showLink();
    if (show === null) {
      return null;
    }
    return show ?? parentCommands(this.episode());
  });
  /** Subject-scoped views pass their own subject so the card's chip adds new information. */
  readonly excludeSubject = input<string | undefined>(undefined);
  /** Curator-only: show a star to promote/demote this episode in the homepage hero. */
  readonly showPromote = input(false);
  /** Whether this episode is currently in the curated hero list. */
  readonly promoted = input(false);
  /**
   * Queue membership from the parent (`playerService.queuedKeys().has(id)`).
   * Kept as an input so OnPush only refreshes posters whose flag actually flipped.
   */
  readonly queued = input(false);

  readonly play = output<SearchDisplayEpisode>();
  readonly promoteToggle = output<SearchDisplayEpisode>();

  protected readonly displayCatalogName = displayCatalogName;

  protected readonly imageUrl = computed(() =>
    episodeImageUrl(this.episode())?.toString()
  );

  /** YouTube / external video → wide 16:9; Spotify/Apple/feed art → square. */
  protected readonly artAspect = computed(() => episodeArtAspect(this.episode()));

  protected readonly playable = computed(() => canPlayEpisode(this.episode()));

  /** In-app queue only when we can embed; outbound Watch has nothing to enqueue. */
  protected readonly queueable = computed(() => canEmbedEpisode(this.episode()));

  protected readonly playLabel = computed(() => playActionLabel(this.episode()));

  protected readonly duration = computed(() => {
    const raw = this.episode().duration ?? '';
    const cleaned = raw.split('.')[0];
    return cleaned.startsWith('0') ? cleaned.substring(1) : cleaned;
  });

  protected readonly languageBadge = computed((): LanguageFlagBadge | undefined =>
    languageFlagBadgeForEpisode(this.episode(), this.viewerLocale())
  );

  protected readonly releaseLabel = computed(() =>
    releaseDateLabel(this.episode().release, this.episode().releaseYearOnly)
  );

  /** One subject per card so a title alone doesn't have to explain what the episode is about. */
  protected readonly subject = computed((): string | undefined =>
    pickCardSubject(this.episode().subjects, this.excludeSubject())
  );

  onPlay(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    startEpisodePlayback(this.episode(), (ep) => this.play.emit(ep));
  }

  onToggleQueue(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (this.queueable()) {
      this.playerService.toggleQueue(this.episode());
    }
  }

  onPromoteToggle(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.promoteToggle.emit(this.episode());
  }
}

/** http(s) only. javascript: and other schemes are not links. */
function safeHttpHref(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:' ? value : undefined;
  } catch {
    return undefined;
  }
}
