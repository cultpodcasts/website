import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { languageLabel } from '../languages';
import { hasChoices, isChosen, offeredLanguage, suggestedTerms, toggleChoice, toggleLanguage } from '../staged-choices.util';
import type { StagedSubmissionChoices, StagedSubmitterNotes } from '../staged-submission.interface';

/**
 * The submitter's notes on a staged item, each applied or undone on its own (website#915). It never saves: it emits
 * the whole set of choices, and shows what creating the episode will do with the saved ones.
 */
@Component({
  selector: 'app-staged-submitter-choices',
  imports: [MatButtonModule],
  templateUrl: './staged-submitter-choices.component.html',
  styleUrl: './staged-submitter-choices.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class StagedSubmitterChoicesComponent {
  readonly notes = input<StagedSubmitterNotes | null | undefined>();
  readonly choices = input<StagedSubmissionChoices | null | undefined>();
  readonly disabled = input(false);
  /** False where the notes only inform: they can be applied to a podcast episode alone. */
  readonly canApply = input(true);
  readonly choicesChange = output<StagedSubmissionChoices>();

  protected readonly terms = computed(() => suggestedTerms(this.notes()?.suggestedSearchTerms));
  protected readonly language = computed(() => offeredLanguage(this.notes()?.languageCode));
  protected readonly saved = computed(() => hasChoices(this.choices()));
  protected readonly isChosen = isChosen;

  protected label(code: string): string {
    return languageLabel(code, 'en');
  }

  protected toggle(list: 'addSubjects' | 'removeSubjects' | 'searchTerms', value: string): void {
    this.choicesChange.emit(toggleChoice(this.choices(), list, value));
  }

  protected toggleLanguage(code: string): void {
    this.choicesChange.emit(toggleLanguage(this.choices(), code));
  }
}
