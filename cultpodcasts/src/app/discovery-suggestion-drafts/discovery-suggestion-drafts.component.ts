import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { SuggestionDraftStore, TypedSuggestion } from './suggestion-draft.store';

/**
 * Plain native form controls on purpose: a supervised discovery agent fills them through a browser (website #822).
 * Clicks and keys stop here so they never toggle the card's selection.
 */
@Component({
  selector: 'app-discovery-suggestion-drafts',
  templateUrl: './discovery-suggestion-drafts.component.html',
  styleUrl: './discovery-suggestion-drafts.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(click)': '$event.stopPropagation()',
    '(keydown)': '$event.stopPropagation()'
  }
})
export class DiscoverySuggestionDraftsComponent {
  resultId = input.required<string>();
  protected readonly store = inject(SuggestionDraftStore);
  protected readonly incomplete = signal(false);
  /** Once open it stays open while being edited, even when every field is emptied. */
  protected readonly opened = signal(false);

  onToggle(event: Event): void {
    this.opened.set((event.target as HTMLDetailsElement).open);
  }

  type(field: keyof TypedSuggestion, event: Event): void {
    this.incomplete.set(false);
    this.store.type(this.resultId(), field, (event.target as HTMLInputElement).value);
  }

  add(event: Event): void {
    event.preventDefault();
    const added = this.store.add(this.resultId());
    this.incomplete.set(!added);
    if (added) {
      // A fill and Add in one tick never renders the typed value, so the [value] binding alone would not clear it.
      (event.target as HTMLFormElement).reset();
    }
  }
}
