import { CdkTextareaAutosize, TextFieldModule } from '@angular/cdk/text-field';
import { KeyValuePipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  inject,
  input,
  linkedSignal,
  OnInit,
  output,
  signal,
  TemplateRef
} from '@angular/core';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTabsModule } from '@angular/material/tabs';
import { ApprovalStatusDto } from '@cultpodcasts/contracts';
import { ApprovalDecision } from '../api-episode.interface';
import { EditPersonDialogComponent } from '../edit-person-dialog/edit-person-dialog.component';
import { EpisodeForm } from '../episode-form.interface';
import {
  addAdditionalUrlControl,
  additionalServicePreviewKey,
  applyGuestSelection,
  clearFormControl,
  clearNonNullableStringControl,
  collectEpisodeImagePreviews,
  type EpisodeImageService,
  hasNonEmptyUrlValue,
  noCompareFunction,
  openExternalUrl,
  personLabel,
  regroupGuests as regroupGuestsPure,
  regroupSubjects as regroupSubjectsPure,
  removeAdditionalUrlControl,
  withoutGuestSuggestion
} from '../episode-form.util';
import { FeatureSwitch } from '../feature-switch.enum';
import { FeatureSwitchService } from '../feature-switch-service';
import { FilmYouTubeAlternatesEditComponent } from '../film-youtube-alternates-edit/film-youtube-alternates-edit.component';
import subjectNamesConfig from '../hoisted-subject-names.json';
import { ImagePreviewDialogComponent } from '../image-preview-dialog/image-preview-dialog.component';
import { Person } from '../person.interface';
import { PersonMatch } from '../person-match.interface';
import { normalizeHashTagControl } from '../podcast-form.util';
import { SELECT_REORDER } from '../select-reorder';
import { serviceLabelForUrl } from '../service-catalog';

/**
 * The tabbed podcast episode form (Details, Flags, Urls, Meta with the subjects, Images, Also on YouTube, Guests and
 * an optional Catalogue tab), without a dialog around it. The Edit Episode dialog hosts it today, and the staged Add
 * dialog can host it for a podcast episode. It owns what happens inside the form: the subject and guest lists with
 * their type-to-filter, the additional URLs, the image previews, the hash tag clean-up and adding or editing a person.
 * The host owns everything else: it builds the {@link FormGroup} (`buildEpisodeForm`), loads the lookups passed in as
 * inputs, supplies a fresh people list after a person is added or edited, shows loading and errors, saves, and
 * provides the optional Catalogue tab content.
 */
@Component({
  selector: 'app-episode-edit-form',
  imports: [
    SELECT_REORDER,
    ReactiveFormsModule,
    NgTemplateOutlet,
    MatTabsModule,
    MatFormFieldModule,
    MatSelectModule,
    MatExpansionModule,
    CdkTextareaAutosize,
    TextFieldModule,
    MatInputModule,
    MatCheckboxModule,
    MatButtonModule,
    KeyValuePipe,
    MatDividerModule,
    MatIconModule,
    FilmYouTubeAlternatesEditComponent
  ],
  templateUrl: './episode-edit-form.component.html',
  styleUrl: './episode-edit-form.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EpisodeEditFormComponent implements OnInit {
  readonly form = input.required<FormGroup<EpisodeForm>>();
  /** The podcast the episode belongs to, shown on Details. */
  readonly podcastName = input('');
  /** Every subject option (the episode's subjects first, then the catalogue). */
  readonly allSubjects = input<string[]>([]);
  /** The podcast's default subject, hoisted to the top of the subject list. */
  readonly defaultSubject = input<string | null>(null);
  /** Everyone who can be picked as a guest. */
  readonly people = input<Person[]>([]);
  /** People already resolved for the episode's stored guests. */
  readonly episodeGuestPeople = input<Person[]>([]);
  /** People matched in the title or description who are not guests yet; picking one removes it from the list. */
  readonly guestSuggestions = input<PersonMatch[]>([]);
  readonly languages = input<Record<string, string>>({});
  /** A held split-off's status (null means approved): shows the Approve / Reject controls on Flags. */
  readonly approvalStatus = input<ApprovalStatusDto | null>(null);
  /** The curator's pending Approve / Reject choice. */
  readonly approvalDecision = input<ApprovalDecision | null>(null);
  /**
   * Fetches the people list again after a person is added or edited, so the new person can be picked. Undefined
   * keeps the list as it was.
   */
  readonly reloadPeople = input<() => Promise<Person[] | undefined>>(async () => undefined);
  /** Optional content for a last Catalogue tab (curator moves). No tab when null. */
  readonly catalogueTab = input<TemplateRef<unknown> | null>(null);

  readonly approvalDecisionPicked = output<ApprovalDecision>();
  /** The form was submitted from the keyboard (Enter in a field). */
  readonly submitted = output<void>();

  protected readonly FeatureSwitch = FeatureSwitch;
  protected readonly ApprovalStatusDto = ApprovalStatusDto;
  protected readonly featureSwitchService = inject(FeatureSwitchService);
  private readonly dialog = inject(MatDialog);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly hoistedSubjectNames: string[] = subjectNamesConfig.hostedSubjectNames;
  readonly enableDesktopSubjectTypingFilter: boolean = typeof window !== 'undefined'
    && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  protected readonly personLabel = personLabel;
  protected readonly noCompareFunction = noCompareFunction;
  protected readonly hasNonEmptyUrlValue = hasNonEmptyUrlValue;
  protected readonly openExternalUrl = openExternalUrl;
  protected readonly clearField = clearFormControl;
  protected readonly clearNonNullableStringControl = clearNonNullableStringControl;
  protected readonly serviceLabelForUrl = serviceLabelForUrl;
  protected readonly additionalServicePreviewKey = additionalServicePreviewKey;

  readonly selectedSubjects = signal<string[]>([]);
  readonly hoistedSubjects = signal<string[]>([]);
  readonly otherSubjects = signal<string[]>([]);
  readonly subjectsFilterTerm = signal<string>('');
  private allPeople: Person[] = [];
  readonly selectedGuests = signal<Person[]>([]);
  readonly otherPeople = signal<Person[]>([]);
  readonly guestsFilterTerm = signal<string>('');
  /** The suggestions still on offer: the input, less any the curator has added. */
  protected readonly remainingSuggestions = linkedSignal(() => this.guestSuggestions());

  ngOnInit(): void {
    this.allPeople = this.people();
    this.regroupGuests(this.form().controls.guests.value);
    this.regroupSubjects(this.form().controls.subjects.value);
  }

  /** RPP #1484: awaiting approval or rejected: hidden until a curator approves it. Null means approved. */
  protected isHeldSplitOff(): boolean {
    return this.approvalStatus() != null;
  }

  addAdditionalUrl() {
    addAdditionalUrlControl(this.form());
  }

  removeAdditionalUrl(index: number) {
    removeAdditionalUrlControl(this.form(), index);
  }

  normalizeHashTag() {
    normalizeHashTagControl(this.form().controls.hashTag);
  }

  previewImage(service: EpisodeImageService) {
    const images = collectEpisodeImagePreviews(this.form());
    if (images.length === 0) {
      return;
    }
    this.dialog.open(ImagePreviewDialogComponent, {
      data: { images, initialService: service },
      maxWidth: 'min(920px, 95vw)',
      width: 'min(920px, 95vw)'
    });
  }

  onSubjectsSelectionChange() {
    this.regroupSubjects(this.form().controls.subjects.value);
  }

  onSubjectsDropdownOpenChange(opened: boolean) {
    if (!opened) {
      this.subjectsFilterTerm.set('');
      this.regroupSubjects(this.form().controls.subjects.value);
    }
  }

  onSubjectsDropdownKeydown(event: KeyboardEvent) {
    if (!this.enableDesktopSubjectTypingFilter) {
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }

    if (event.key === 'Backspace') {
      const subjectsFilterTerm = this.subjectsFilterTerm();
      if (subjectsFilterTerm.length > 0) {
        this.subjectsFilterTerm.set(subjectsFilterTerm.substring(0, subjectsFilterTerm.length - 1));
        this.regroupSubjects(this.form().controls.subjects.value);
      }
      event.preventDefault();
      return;
    }

    if (event.key === 'Escape') {
      this.subjectsFilterTerm.set('');
      this.regroupSubjects(this.form().controls.subjects.value);
      event.preventDefault();
      return;
    }

    if (event.key.length === 1) {
      this.subjectsFilterTerm.set(this.subjectsFilterTerm() + event.key);
      this.regroupSubjects(this.form().controls.subjects.value);
      event.preventDefault();
    }
  }

  regroupSubjects(selected: string[] | null | undefined) {
    const { selectedSubjects, hoistedSubjects, otherSubjects } = regroupSubjectsPure(
      selected, this.allSubjects(), this.defaultSubject(), this.hoistedSubjectNames, this.subjectsFilterTerm()
    );
    this.selectedSubjects.set(selectedSubjects);
    this.hoistedSubjects.set(hoistedSubjects);
    this.otherSubjects.set(otherSubjects);
  }

  onGuestsSelectionChange() {
    this.regroupGuests(this.form().controls.guests.value);
  }

  onGuestsDropdownOpenChange(opened: boolean) {
    if (!opened) {
      this.guestsFilterTerm.set('');
      this.regroupGuests(this.form().controls.guests.value);
    }
  }

  onGuestsDropdownKeydown(event: KeyboardEvent) {
    if (!this.enableDesktopSubjectTypingFilter) {
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }

    if (event.key === 'Backspace') {
      const guestsFilterTerm = this.guestsFilterTerm();
      if (guestsFilterTerm.length > 0) {
        this.guestsFilterTerm.set(guestsFilterTerm.substring(0, guestsFilterTerm.length - 1));
        this.regroupGuests(this.form().controls.guests.value);
      }
      event.preventDefault();
      return;
    }

    if (event.key === 'Escape') {
      this.guestsFilterTerm.set('');
      this.regroupGuests(this.form().controls.guests.value);
      event.preventDefault();
      return;
    }

    if (event.key.length === 1) {
      this.guestsFilterTerm.set(this.guestsFilterTerm() + event.key);
      this.regroupGuests(this.form().controls.guests.value);
      event.preventDefault();
    }
  }

  regroupGuests(selected: string[] | null | undefined) {
    const { selectedGuests, otherPeople } = regroupGuestsPure(
      this.allPeople, this.episodeGuestPeople(), selected, this.guestsFilterTerm()
    );
    this.selectedGuests.set(selectedGuests);
    this.otherPeople.set(otherPeople);
  }

  addSuggestedGuest(person: Person) {
    if (!person?.name) {
      return;
    }
    this.applyGuestSelectionState(person.name, person);
    this.remainingSuggestions.set(withoutGuestSuggestion(this.remainingSuggestions(), person.name));
  }

  openAddPerson() {
    const dialogRef = this.dialog.open(EditPersonDialogComponent, {
      data: { create: true, personName: this.guestsFilterTerm() || undefined },
      disableClose: true,
      autoFocus: true,
      width: '90%'
    });
    dialogRef.afterClosed().subscribe(async result => {
      if (result?.updated && result.personName) {
        await this.refreshPeopleAndSelect(result.personName, result.person);
      }
    });
  }

  openEditPerson(person: Person) {
    const dialogRef = this.dialog.open(EditPersonDialogComponent, {
      data: { create: false, personName: person.name },
      disableClose: true,
      autoFocus: true,
      width: '90%'
    });
    dialogRef.afterClosed().subscribe(async result => {
      if (result?.updated) {
        await this.refreshPeopleAndSelect(person.name);
      }
    });
  }

  private async refreshPeopleAndSelect(personName: string, created?: Person) {
    let fetched: Person[] | undefined;
    try {
      fetched = await this.reloadPeople()();
    } catch {
      fetched = undefined;
    }

    this.applyGuestSelectionState(personName, created, fetched);
  }

  private applyGuestSelectionState(personName: string, person?: Person, fetched?: Person[]) {
    const result = applyGuestSelection({
      allPeople: this.allPeople,
      fetched,
      currentGuests: this.form().controls.guests.value,
      personName,
      person,
      episodeGuestPeople: this.episodeGuestPeople(),
      filterTerm: ''
    });
    this.allPeople = result.allPeople;
    this.guestsFilterTerm.set('');
    this.selectedGuests.set(result.selectedGuests);
    this.otherPeople.set(result.otherPeople);
    this.cdr.detectChanges();
    const guests = this.form().controls.guests;
    const before = JSON.stringify(guests.value ?? []);
    guests.setValue(result.guests);
    // A button, not the select, changed the list: the host still has to see it as unsaved.
    if (JSON.stringify(result.guests ?? []) !== before) {
      guests.markAsDirty();
    }
  }
}
