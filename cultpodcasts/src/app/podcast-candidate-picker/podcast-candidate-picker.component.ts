import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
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
  /** Arrow keys also pick. Only for a host where a pick selects; where it settles the choice, leave off. */
  readonly selectOnArrow = input<boolean>(false);
  readonly picked = output<AmbiguousNameCandidate>();

  /** The card arrowed to, while focus stays in the group. */
  private readonly focusedId = signal<string | undefined>(undefined);

  /** A radio group is one tab stop: the arrowed-to card, else the selected one, else the first. */
  protected readonly tabStopId = computed(() => {
    const ids = this.candidates().map((c) => c.id);
    return [this.focusedId(), this.selectedId()].find((id) => id && ids.includes(id)) ?? ids[0];
  });

  protected readonly displayCatalogName = displayCatalogName;

  protected pick(candidate: AmbiguousNameCandidate): void {
    if (this.disabled() || !candidate.id) {
      return;
    }
    this.picked.emit(candidate);
  }

  protected onKeydown(event: KeyboardEvent, index: number): void {
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1
        : 0;
    if (!step || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    event.preventDefault();
    const candidates = this.candidates();
    const next = (index + step + candidates.length) % candidates.length;
    const group = (event.currentTarget as HTMLElement).closest('[role="radiogroup"]')!;
    group.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next].focus();
    this.focusedId.set(candidates[next].id);
    if (this.selectOnArrow()) {
      this.pick(candidates[next]);
    }
  }

  protected onFocusout(event: FocusEvent): void {
    if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
      this.focusedId.set(undefined);
    }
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
