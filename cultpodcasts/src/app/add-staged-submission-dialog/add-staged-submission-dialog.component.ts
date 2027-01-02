import type { StagedSubmissionCommitOutcomeDto, StagedSubmissionDto } from '@cultpodcasts/contracts';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatRadioModule } from '@angular/material/radio';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApplePodcastsSvgComponent } from '../apple-podcasts-svg/apple-podcasts-svg.component';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { bindTabBusy } from '../bind-tab-busy';
import { addBlockedReason as permissionBlockedReason, pendingRowActions } from '../pending-submissions.util';
import { serviceDescriptor } from '../service-catalog';
import { SubmitSeriesResolveService } from '../submit-series-resolve.service';
import type {
  StagedContentKind,
  StagedIdentityDecision,
  StagedItemWithChoices,
  StagedLanguageDecision,
  StagedSubmissionChoices
} from '../staged-submission.interface';
import { StagedSubmitterChoicesComponent } from '../staged-submitter-choices/staged-submitter-choices.component';
import { stagedFacts, stagedLinks, stagedThumbnail } from '../staged-details.util';
import { choicesRefusalMessage, hasChoices } from '../staged-choices.util';
import { StagedSubmissionService } from '../staged-submission.service';
import {
  addBlockedReason,
  buildStagedCommitRequest,
  claimedOwnerRefusal,
  ClaimedOwnerRefusal,
  hasIdentityHold,
  hasLanguageHold,
  initialParentChoice,
  kindPreselection,
  parentKindOf,
  parentSteering,
  StagedParentChoice,
  StagedParentMode,
  stagedCommitRefusalMessage,
  STAGED_KIND_OPTIONS
} from '../staged-submission.util';

export interface AddStagedSubmissionDialogData {
  stagedId: string;
}

/**
 * How the dialog closed. `committed` and `discarded` end the item; `closed` keeps it pending (Close, 14-day expiry),
 * so the opener offers "Saved as pending: Resume".
 */
export interface AddStagedSubmissionDialogResult {
  result: 'committed' | 'discarded' | 'closed';
  stagedId: string;
  /** The commit command outcome (never the item) when `result` is `committed`. */
  outcome?: StagedSubmissionCommitOutcomeDto;
}

const PARENT_LABELS = { Podcast: 'podcast', TvShow: 'TV show', NewsOrganisation: 'news organisation' } as const;

/**
 * The staged Add dialog (website #756, RPP #1211 S13): a submitted link held in `StagedSubmissions` until a curator
 * confirms the kind and the parent. Header (URL, service icon, image, title, best-guess chip with reasons), kind
 * picker, parent per kind (find an existing one by name, or create one with the name prefilled), the R2 steering
 * notes, the editable title and description, inline language and identity prompts, and Add / Discard / Close.
 * Close keeps the item pending. Nothing here can ask for index-all-episodes: a parent made here never gets it.
 */
@Component({
  selector: 'app-add-staged-submission-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatRadioModule,
    ApplePodcastsSvgComponent,
    StagedSubmitterChoicesComponent
  ],
  templateUrl: './add-staged-submission-dialog.component.html',
  styleUrl: './add-staged-submission-dialog.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AddStagedSubmissionDialogComponent implements OnInit {
  private readonly data = inject<AddStagedSubmissionDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<AddStagedSubmissionDialogComponent, AddStagedSubmissionDialogResult>>(MatDialogRef);
  private readonly staged = inject(StagedSubmissionService);
  private readonly resolve = inject(SubmitSeriesResolveService);
  private readonly router = inject(Router);

  protected readonly kindOptions = STAGED_KIND_OPTIONS;
  readonly isLoading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly item = signal<StagedItemWithChoices | null>(null);
  readonly isSavingChoices = signal(false);
  readonly choicesError = signal<string | null>(null);
  readonly hasSavedChoices = computed(() => hasChoices(this.item()?.choices));
  readonly kind = signal<StagedContentKind>('Episode');
  readonly parent = signal<StagedParentChoice>({ mode: 'none', existingId: null, newName: '' });
  readonly languageDecision = signal<StagedLanguageDecision | undefined>(undefined);
  readonly identityDecision = signal<StagedIdentityDecision | undefined>(undefined);
  readonly isSending = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly claimed = signal<ClaimedOwnerRefusal | null>(null);
  readonly probeMessage = signal<string | null>(null);
  readonly isProbing = signal(false);
  readonly confirmingDiscard = signal(false);

  private readonly _tabBusy = (bindTabBusy(computed(() => this.isSending() || this.isSavingChoices())), true);

  readonly title = new FormControl('', { nonNullable: true });
  readonly description = new FormControl('', { nonNullable: true });
  readonly newName = new FormControl('', { nonNullable: true });
  readonly searchName = new FormControl('', { nonNullable: true });
  readonly discardReason = new FormControl('', { nonNullable: true });

  readonly image = computed(() => { const item = this.item(); return item ? stagedThumbnail(item) : null; });
  readonly facts = computed(() => { const item = this.item(); return item ? stagedFacts(item) : []; });
  readonly links = computed(() => { const item = this.item(); return item ? stagedLinks(item) : []; });
  /** Counts kind changes, so a parent lookup that answers late is ignored. */
  private lookup = 0;

  readonly preselection = computed(() => {
    const item = this.item();
    return item ? kindPreselection(item) : null;
  });
  readonly parentKind = computed(() => parentKindOf(this.kind()));
  readonly parentLabel = computed(() => {
    const kind = this.parentKind();
    return kind ? PARENT_LABELS[kind] : '';
  });
  readonly steering = computed(() => {
    const item = this.item();
    return item ? parentSteering(item, this.kind(), this.parent().mode) : null;
  });
  readonly isPending = computed(() => this.item()?.state === 'Staged');
  readonly hasLanguageHold = computed(() => { const item = this.item(); return !!item && hasLanguageHold(item); });
  readonly hasIdentityHold = computed(() => { const item = this.item(); return !!item && hasIdentityHold(item); });
  readonly serviceIcon = computed(() => {
    const service = this.item()?.service;
    return service ? serviceDescriptor(service) : null;
  });
  readonly kindLabel = computed(() => this.kindOptions.find(option => option.kind === this.kind())?.label ?? '');
  /** Search the podcast catalogue for the owner when a podcast already claims it (Move to TV show is on that podcast's episode). */
  readonly ownerSearchQuery = computed(() => {
    const owner = this.item()?.owner;
    return owner?.title?.trim() || owner?.youTubeChannelId || owner?.spotifyShowId || (owner?.applePodcastId != null ? String(owner.applePodcastId) : '');
  });

  private readonly titleValue = signal('');
  private readonly newNameValue = signal('');

  private readonly auth = inject(AuthServiceWrapper);
  private readonly roles = toSignal(this.auth.roles, { initialValue: [] as string[] });
  /** Why this user may not add the item at all: the same rule as the pending row (#953). */
  readonly notPermittedReason = computed(() => {
    const item = this.item();
    return item ? permissionBlockedReason(this.roles(), item, this.auth.userSubject()) : null;
  });

  /** The same rule as the pending row's Discard. */
  readonly canDiscard = computed(() => {
    const item = this.item();
    return !!item && pendingRowActions(this.roles(), item).discard;
  });

  /** Why Add cannot be pressed yet, or null. */
  readonly blockedReason = computed(() => {
    const item = this.item();
    if (!item || !this.isPending()) {
      return 'This item is not pending.';
    }
    const notPermitted = this.notPermittedReason();
    if (notPermitted) {
      return notPermitted;
    }
    if (this.isSavingChoices()) {
      return 'Saving your choice.';
    }
    if (this.kind() !== 'Episode' && this.hasSavedChoices()) {
      return 'Clear the saved choices to add this as something other than a podcast episode.';
    }
    return addBlockedReason(item, {
      kind: this.kind(),
      parent: { ...this.parent(), newName: this.newNameValue() },
      title: this.titleValue(),
      languageDecision: this.languageDecision(),
      identityDecision: this.identityDecision()
    });
  });

  constructor() {
    this.title.valueChanges.subscribe(value => this.titleValue.set(value));
    this.newName.valueChanges.subscribe(value => this.newNameValue.set(value));
  }

  async ngOnInit(): Promise<void> {
    try {
      const item = await firstValueFrom(this.staged.get(this.data.stagedId));
      this.item.set(item);
      this.title.setValue(item.scraped.title ?? '');
      this.description.setValue(item.scraped.description ?? '');
      const preselection = kindPreselection(item);
      this.applyKind(preselection.kind);
      this.isLoading.set(false);
    } catch (error) {
      console.error(error);
      this.loadError.set(error instanceof HttpErrorResponse && error.status === 404
        ? 'This item has expired or is no longer pending.'
        : 'The pending item could not be loaded.');
      this.isLoading.set(false);
    }
  }

  /** A kind the curator picked: where no parent was proposed for it, look the name up (#959). */
  selectKind(kind: StagedContentKind): void {
    this.applyKind(kind);
    void this.lookUpParent();
  }

  private applyKind(kind: StagedContentKind): void {
    this.lookup++;
    const item = this.item();
    if (!item) {
      return;
    }
    this.kind.set(kind);
    const choice = initialParentChoice(item, kind);
    this.parent.set(choice);
    this.newName.setValue(choice.newName);
    this.searchName.setValue(choice.existingName ?? choice.newName);
    this.probeMessage.set(null);
    this.claimed.set(null);
    this.submitError.set(null);
  }

  /**
   * Preselects Find existing when exactly one parent has the name. The reply is dropped if the kind changed again or
   * the curator has typed or picked anything since.
   */
  private async lookUpParent(): Promise<void> {
    const parentKind = this.parentKind();
    const choice = this.parent();
    const name = choice.newName.trim();
    if (!parentKind || choice.mode !== 'new' || !name) {
      return;
    }
    const lookup = this.lookup;
    let found: { id: string; name: string } | null = null;
    try {
      if (parentKind === 'Podcast') {
        const probe = await this.resolve.probeByName(name);
        if (probe.kind === 'unique' && probe.podcast.id) {
          found = { id: probe.podcast.id, name: probe.podcast.name ?? name };
        }
      } else {
        const probe = await this.resolve.probeParentByName(parentKind === 'TvShow' ? 'tv' : 'news', name);
        if (probe.kind === 'unique') {
          found = probe;
        }
      }
    } catch (error) {
      console.error(error);
    }
    if (found && lookup === this.lookup && this.parent() === choice
      && this.newName.value === choice.newName && this.searchName.value === choice.newName) {
      this.chooseExisting(found.id, found.name);
      this.searchName.setValue(found.name);
    }
  }

  selectParentMode(mode: StagedParentMode): void {
    const current = this.parent();
    this.parent.set({ ...current, mode });
    this.probeMessage.set(null);
  }

  /** Finds a parent by its exact name (podcast, TV show or news organisation), as the Series picker does. */
  async findParent(): Promise<void> {
    const name = this.searchName.value.trim();
    const parentKind = this.parentKind();
    if (!name || !parentKind || this.isProbing()) {
      return;
    }
    this.isProbing.set(true);
    this.probeMessage.set(null);
    try {
      const label = this.parentLabel();
      if (parentKind === 'Podcast') {
        const probe = await this.resolve.probeByName(name);
        if (probe.kind === 'unique') {
          if (probe.podcast.id) {
            this.chooseExisting(probe.podcast.id, probe.podcast.name ?? name);
          }
        } else {
          this.probeMessage.set(probe.kind === 'missing'
            ? `No ${label} is named "${name}".`
            : probe.kind === 'conflict'
              ? `More than one ${label} is named "${name}". Use Create new, or pick one from its page.`
              : `The ${label} could not be looked up.`);
        }
      } else {
        const probe = await this.resolve.probeParentByName(parentKind === 'TvShow' ? 'tv' : 'news', name);
        if (probe.kind === 'unique') {
          this.chooseExisting(probe.id, probe.name);
        } else {
          this.probeMessage.set(probe.kind === 'missing'
            ? `No ${label} is named "${name}".`
            : probe.kind === 'conflict'
              ? `More than one ${label} is named "${name}".`
              : `The ${label} could not be looked up.`);
        }
      }
    } finally {
      this.isProbing.set(false);
    }
  }

  private chooseExisting(id: string, name: string): void {
    this.parent.set({ mode: 'existing', existingId: id, existingName: name, newName: this.newName.value });
    this.probeMessage.set(`Found ${this.parentLabel()} "${name}".`);
  }

  clearExisting(): void {
    this.parent.set({ ...this.parent(), existingId: null, existingName: null });
    this.probeMessage.set(null);
  }

  /**
   * Saves the whole set of choices, then GETs the item: the command only acknowledges, and the GET brings the saved
   * choices and the ETag the next command needs. The edited title and description are left alone.
   */
  async saveChoices(choices: StagedSubmissionChoices): Promise<void> {
    const item = this.item();
    if (!item?.etag || this.isSavingChoices() || this.isSending()) {
      return;
    }
    this.isSavingChoices.set(true);
    this.choicesError.set(null);
    try {
      await firstValueFrom(this.staged.setChoices(item.id, item.etag, choices));
    } catch (error) {
      console.error(error);
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      this.choicesError.set(choicesRefusalMessage(status, error instanceof HttpErrorResponse ? error.error : null));
    }
    // Read again after a refusal too: a 409 or 412 means the item has moved on.
    try {
      this.item.set(await firstValueFrom(this.staged.get(item.id)));
    } catch (error) {
      console.error(error);
      this.choicesError.set('The item could not be read again. Close it and resume to reload.');
      this.item.set({ ...item, etag: null });
    }
    this.isSavingChoices.set(false);
  }

  /** Close keeps the item pending: the opener says "Saved as pending: Resume". */
  close(): void {
    this.dialogRef.close({ result: 'closed', stagedId: this.data.stagedId });
  }

  async add(): Promise<void> {
    const item = this.item();
    if (!item || this.blockedReason() !== null || this.isSending()) {
      return;
    }
    const etag = item.etag;
    if (!etag) {
      this.submitError.set('The item could not be confirmed. Close it and resume to reload.');
      return;
    }
    this.isSending.set(true);
    this.submitError.set(null);
    this.claimed.set(null);
    const request = buildStagedCommitRequest({
      item,
      kind: this.kind(),
      parent: { ...this.parent(), newName: this.newName.value },
      title: this.title.value,
      description: this.description.value,
      languageDecision: this.languageDecision(),
      identityDecision: this.identityDecision()
    });
    try {
      const response = await firstValueFrom(this.staged.commit(item.id, etag, request));
      this.dialogRef.close({ result: 'committed', stagedId: item.id, outcome: response.body ?? undefined });
    } catch (error) {
      console.error(error);
      this.isSending.set(false);
      if (error instanceof HttpErrorResponse) {
        const outcome = error.error as StagedSubmissionCommitOutcomeDto | null;
        const claim = claimedOwnerRefusal(error.status, outcome);
        if (claim) {
          this.claimed.set(claim);
          return;
        }
        this.submitError.set(stagedCommitRefusalMessage(error.status, error.error));
        return;
      }
      this.submitError.set('The item could not be added. Try again.');
    }
  }

  askDiscard(): void {
    this.confirmingDiscard.set(true);
  }

  keep(): void {
    this.confirmingDiscard.set(false);
  }

  async discard(): Promise<void> {
    const item = this.item();
    const reason = this.discardReason.value.trim();
    if (!item || !this.canDiscard() || this.isSending()) {
      return;
    }
    this.isSending.set(true);
    this.submitError.set(null);
    try {
      await firstValueFrom(this.staged.discard(item.id, reason));
      this.dialogRef.close({ result: 'discarded', stagedId: item.id });
    } catch (error) {
      console.error(error);
      this.isSending.set(false);
      this.submitError.set(error instanceof HttpErrorResponse
        ? stagedCommitRefusalMessage(error.status, error.error)
        : 'The item could not be discarded. Try again.');
    }
  }

  /** The claimed owner is held by a podcast: find its episode in search, where Edit Episode has Move to TV show. */
  async moveToTvShow(): Promise<void> {
    const query = this.ownerSearchQuery();
    this.close();
    if (query) {
      await this.router.navigate(['/search', query]);
    }
  }
}
