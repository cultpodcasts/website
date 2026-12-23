import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { AmbiguousNameCandidate } from '../ambiguous-name-candidate';
import { displayCatalogName } from '../display-catalog-name';

/**
 * The one candidate picker for an ambiguous podcast choice: the Submit URL 409 dialog
 * (`SubmitSeriesConflictDialogComponent`) and the Discovery identity hold card (#780) both render it.
 * It shows what tells same-name or shared-channel podcasts apart and reports the click; the host decides
 * whether a click settles the choice (the dialog closes) or only selects it (the hold card waits for Resolve).
 */
@Component({
  selector: 'app-podcast-candidate-picker',
  templateUrl: './podcast-candidate-picker.component.html',
  styleUrl: './podcast-candidate-picker.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PodcastCandidatePickerComponent {
  readonly candidates = input.required<readonly AmbiguousNameCandidate[]>();
  /** Id of the highlighted candidate; omit when the host does not keep a selection. */
  readonly selectedId = input<string | null | undefined>(null);
  /** Shown for a candidate that has no name. */
  readonly fallbackName = input<string>('');
  /** Accessible name of the group. */
  readonly label = input<string>('Choose podcast');
  readonly disabled = input<boolean>(false);
  readonly picked = output<AmbiguousNameCandidate>();

  protected readonly displayCatalogName = displayCatalogName;

  protected pick(candidate: AmbiguousNameCandidate): void {
    if (this.disabled() || !candidate.id) {
      return;
    }
    this.picked.emit(candidate);
  }

  protected hasDetails(candidate: AmbiguousNameCandidate): boolean {
    return candidate.spotifyId !== undefined
      || candidate.appleId !== undefined
      || candidate.youTubeChannelId !== undefined
      || candidate.youTubePlaylistId !== undefined
      || candidate.twitterHandle !== undefined
      || candidate.blueskyHandle !== undefined
      || candidate.removed !== undefined;
  }
}
