import { ChangeDetectionStrategy, Component, input, output, TemplateRef } from '@angular/core';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Person } from '../person.interface';
import { PersonMatch } from '../person-match.interface';
import { ParentIdentityFilled, PlayableEditFieldsComponent } from '../playable-edit-fields/playable-edit-fields.component';
import { PlayableEditForm, PlayableEditVariant } from '../playable-edit-form.util';

/**
 * The edit form of a film, news report or TV episode, without a dialog around it: the `<form id="edit">` and the
 * tabbed {@link PlayableEditFieldsComponent}. The Edit Film, Edit News Report and Edit TV Episode dialogs host it
 * today, and the staged Add dialog can host it for the same kinds. The host owns everything outside the form: it
 * builds the {@link FormGroup} (`buildPlayableEditForm`), loads the lookups passed in as inputs, shows the loading
 * and error states, and saves (the form only reports Enter in a field as `submitted`).
 */
@Component({
  selector: 'app-playable-edit-form',
  imports: [ReactiveFormsModule, PlayableEditFieldsComponent],
  templateUrl: './playable-edit-form.component.html',
  styleUrl: './playable-edit-form.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PlayableEditFormComponent {
  readonly form = input.required<FormGroup<PlayableEditForm>>();
  /** "News Outlet" / "TV Show" / "Film". */
  readonly parentLabel = input.required<string>();
  readonly parentName = input<string>('');
  /** TV episode: parent show guid, for applying parent ids from a lookup. */
  readonly parentId = input<string>('');
  readonly parentImdbId = input<string | null>(null);
  readonly parentTmdbId = input<number | null>(null);
  readonly parentTvdbId = input<number | null>(null);
  /** Every subject option (the item's subjects first, then the catalogue). */
  readonly subjectNames = input<string[]>([]);
  /** The parent's default subject, hoisted to the top. */
  readonly defaultSubject = input<string | null>(null);
  readonly people = input<Person[]>([]);
  readonly guestPeople = input<Person[]>([]);
  readonly guestSuggestions = input<PersonMatch[]>([]);
  readonly languages = input<Record<string, string>>({});
  /** Bold underline on the Meta tab when a stored default language was detected. */
  readonly highlightDefaultLanguage = input(false);
  readonly variant = input<PlayableEditVariant>('news');
  /** Optional content for a last Catalogue tab (curator moves). No tab when null. */
  readonly catalogueTab = input<TemplateRef<unknown> | null>(null);

  /** After a show Look up PATCHes blank ids, so the host can keep its own copy in step. */
  readonly parentIdentityFilled = output<ParentIdentityFilled>();
  /** The form was submitted from the keyboard (Enter in a field). */
  readonly submitted = output<void>();
}
