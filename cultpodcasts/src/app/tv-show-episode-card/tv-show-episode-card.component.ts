import { ChangeDetectionStrategy, Component, input, output } from "@angular/core";
import { SearchDisplayEpisode } from "../search-result-links";
import { contentKindIcon } from "../content-kind-label";
import { EpisodePosterComponent } from "../episode-poster/episode-poster.component";
import { catalogueParentLink, cataloguePlayableLink, tvShowEpisodePageCommands } from "../catalogue-links";

@Component({
  selector: "app-tv-show-episode-card",
  imports: [EpisodePosterComponent],
  templateUrl: "./tv-show-episode-card.component.html",
  styleUrl: "../playable-card-host.sass",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TvShowEpisodeCardComponent {
  readonly episode = input.required<SearchDisplayEpisode>();
  readonly playing = input(false);
  readonly queued = input(false);
  readonly titleAsHtml = input(false);
  readonly showRelease = input(false);
  readonly excludeSubject = input<string | undefined>(undefined);
  /** Curator-only homepage hero star, as on podcast cards. */
  readonly showPromote = input(false);
  readonly promoted = input(false);
  readonly play = output<SearchDisplayEpisode>();
  readonly promoteToggle = output<SearchDisplayEpisode>();
  protected readonly kindIcon = contentKindIcon("TvShowEpisode");
  protected get playable(): string[] {
    const item = this.episode();
    // The nested /news/{org}/{show}/{id} path for a show a news organisation owns (RPP #1414), else /tv.
    return cataloguePlayableLink({ ...item, contentKind: "TvShowEpisode" }) ?? tvShowEpisodePageCommands(item.podcastName, item.id);
  }
  protected get parent(): string[] {
    return catalogueParentLink({ ...this.episode(), contentKind: "TvShowEpisode" }) ?? ["/tv", this.episode().podcastName];
  }
}
