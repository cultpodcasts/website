import type { StagedSubmissionDto } from '@cultpodcasts/contracts';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { bindTabBusy } from '../bind-tab-busy';
import { ConfirmComponent } from '../confirm/confirm.component';
import {
  activePendingItems,
  addBlockedReason,
  addAllHighConfidenceQuestion,
  BulkOutcomeRow,
  bulkOutcomeRows,
  bulkSummary,
  canAddAllHighConfidence,
  canSeeSignedOutQueue,
  canSeeSubmitter,
  guessLabel,
  highConfidenceCandidates,
  isSubmitterOnly,
  pendingErrorMessage,
  pendingRowActions,
  sourceLabel,
  stateLabel,
  supervisedPicksLeftOutOfBulk,
  submitterLabel,
  submitterPermissionLabel,
  ukDateTime
} from '../pending-submissions.util';
import { DiscoverySubmitterNotesComponent } from '../discovery-supervision/discovery-submitter-notes.component';
import { savedChoiceLines, stagedFacts, stagedLinks, stagedParentName, stagedThumbnail } from '../staged-details.util';
import type { StagedItemWithChoices, StagedListItem } from '../staged-submission.interface';
import { StagedSubmissionLauncher } from '../staged-submission-launcher.service';
import { StagedSubmissionService } from '../staged-submission.service';
import { SignedOutQueueComponent } from '../signed-out-queue/signed-out-queue.component';

type RowPanel = { id: string; kind: 'discard' | 'return' };
/** A row's description, read from the item when asked for: the list does not carry it. */
type RowDescription = { text: string | null; message: string | null };

/**
 * The pending submissions page (website #757, RPP #1211 S14, `/pending`): every staged item still waiting. Behind the
 * server flag `submitStaging:Enabled`: with it off the list answers 404 and the page shows an empty list.
 * A Submitter sees only their own items (the server decides from the token), a curator every item. Resume opens the
 * S13 Add dialog; a supervisor approves or returns an item awaiting review; "Add all high-confidence" commits the
 * discovery items whose guess is High (confirm first, one outcome per item). Commands acknowledge, then the page GETs
 * the list again (CQRS): it never binds a command response as the item.
 */
@Component({
  selector: 'app-pending-submissions',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    SignedOutQueueComponent,
    DiscoverySubmitterNotesComponent
  ],
  templateUrl: './pending-submissions.component.html',
  styleUrl: './pending-submissions.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { ngSkipHydration: 'true' }
})
export class PendingSubmissionsComponent implements OnInit {
  private readonly staged = inject(StagedSubmissionService);
  private readonly launcher = inject(StagedSubmissionLauncher);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly auth = inject(AuthServiceWrapper);

  protected readonly roles = toSignal(this.auth.roles, { initialValue: [] as string[] });
  protected readonly isLoading = signal(true);
  protected readonly isWorking = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly items = signal<StagedItemWithChoices[]>([]);
  /** The signed-out queue waits for the first load, so its cards and stills do not paint above the rows and jump away. */
  protected readonly hasLoaded = signal(false);
  protected readonly descriptions = signal<ReadonlyMap<string, RowDescription>>(new Map());
  protected readonly failedImages = signal<ReadonlySet<string>>(new Set());
  protected readonly rowError = signal<{ id: string; message: string } | null>(null);
  protected readonly panel = signal<RowPanel | null>(null);
  protected readonly bulkRows = signal<BulkOutcomeRow[] | null>(null);
  protected readonly bulkMessage = signal<string | null>(null);
  /** Titles of the listed items, captured before the bulk command: a committed item is gone from the list afterwards. */
  private bulkTitles = new Map<string, string>();
  protected readonly reason = new FormControl('', { nonNullable: true });
  private readonly reasonValue = signal('');

  private readonly _tabBusy = (bindTabBusy(this.isWorking), true);

  protected readonly rows = computed(() => activePendingItems(this.items()));
  protected readonly isSubmitterView = computed(() => isSubmitterOnly(this.roles()));
  protected readonly showSubmitter = computed(() => canSeeSubmitter(this.roles()));
  protected readonly showSignedOutQueue = computed(() => canSeeSignedOutQueue(this.roles()));
  protected readonly canBulk = computed(() => canAddAllHighConfidence(this.roles(), this.rows()));
  protected readonly bulkCount = computed(() => highConfidenceCandidates(this.rows()).length);
  protected readonly leftOutOfBulk = computed(() => supervisedPicksLeftOutOfBulk(this.roles(), this.rows()));
  protected readonly canConfirmReason = computed(() => this.reasonValue().trim().length > 0);

  protected readonly guessLabel = guessLabel;
  protected readonly sourceLabel = sourceLabel;
  protected readonly stateLabel = stateLabel;
  protected readonly submitterLabel = submitterLabel;
  protected readonly submitterPermissionLabel = submitterPermissionLabel;
  protected readonly ukDateTime = ukDateTime;
  protected readonly parentName = stagedParentName;
  protected readonly facts = stagedFacts;
  protected readonly links = stagedLinks;
  protected readonly savedChoices = (item: StagedItemWithChoices) => savedChoiceLines(item.choices);
  protected readonly thumbnail = (item: StagedListItem) =>
    this.failedImages().has(item.id) ? null : stagedThumbnail(item);
  /** Only notes that say something: an empty object leaves no heading behind. */
  protected readonly notes = (item: StagedItemWithChoices) => {
    const notes = item.submitterNotes;
    return notes && Object.values(notes).some(value => Array.isArray(value) ? value.length > 0 : !!value) ? notes : null;
  };
  protected readonly blockedReason = (item: StagedListItem) =>
    addBlockedReason(this.roles(), item, this.auth.userSubject());
  protected readonly actionsFor = (item: StagedSubmissionDto) => pendingRowActions(this.roles(), item);

  constructor() {
    this.reason.valueChanges.subscribe(value => this.reasonValue.set(value));
  }

  ngOnInit(): void {
    if (isPlatformBrowser(this.platformId)) {
      void this.load();
    }
  }

  /** GET the list. 404 is the server flag being off: an empty list, not an error. */
  async load(): Promise<void> {
    this.isLoading.set(true);
    this.loadError.set(null);
    try {
      this.items.set(await firstValueFrom(this.staged.list()));
    } catch (error) {
      console.error(error);
      this.items.set([]);
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      this.loadError.set(pendingErrorMessage(status, 'load') || null);
    } finally {
      this.isLoading.set(false);
      this.hasLoaded.set(true);
    }
  }

  imageFailed(id: string): void {
    this.failedImages.update(failed => new Set(failed).add(id));
  }

  /** Opens or closes a row's description, reading the item the first time. */
  async toggleDescription(item: StagedSubmissionDto): Promise<void> {
    if (this.descriptions().has(item.id)) {
      this.setDescription(item.id, null);
      return;
    }
    this.setDescription(item.id, { text: null, message: 'Loading…' });
    let loaded: RowDescription;
    try {
      const full = await firstValueFrom(this.staged.get(item.id));
      const text = full.scraped.description?.trim() || null;
      loaded = { text, message: text ? null : 'No description.' };
    } catch (error) {
      console.error(error);
      loaded = { text: null, message: 'The description could not be loaded.' };
    }
    // A row closed while it was loading stays closed.
    if (this.descriptions().has(item.id)) {
      this.setDescription(item.id, loaded);
    }
  }

  private setDescription(id: string, value: RowDescription | null): void {
    this.descriptions.update(all => {
      const next = new Map(all);
      if (value) {
        next.set(id, value);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  async resume(item: StagedSubmissionDto): Promise<void> {
    const result = await this.launcher.open(item.id);
    if (result && result.result !== 'closed') {
      await this.load();
    }
  }

  openPanel(item: StagedSubmissionDto, kind: RowPanel['kind']): void {
    this.reason.setValue('');
    this.rowError.set(null);
    this.panel.set({ id: item.id, kind });
  }

  cancelPanel(): void {
    this.panel.set(null);
    this.reason.setValue('');
  }

  async discard(item: StagedSubmissionDto): Promise<void> {
    const reason = this.reason.value.trim();
    await this.command(item, 'discard', async () => {
      await firstValueFrom(this.staged.discard(item.id, reason));
      this.snackBar.open('Discarded.', 'Ok', { duration: 4000 });
    });
  }

  async approve(item: StagedSubmissionDto): Promise<void> {
    if (!item.etag) {
      this.rowError.set({ id: item.id, message: 'The item could not be confirmed. Reload the list and try again.' });
      return;
    }
    const etag = item.etag;
    await this.command(item, 'approve', async () => {
      const response = await firstValueFrom(this.staged.approve(item.id, etag));
      const outcome = response.body ?? undefined;
      if (outcome?.outcome === 'Committed' || outcome?.outcome === 'AlreadyCommitted') {
        this.launcher.announceAdded(outcome, 'Approved and added.');
      } else {
        this.snackBar.open('Approved.', 'Ok', { duration: 6000 });
      }
    });
  }

  async returnItem(item: StagedSubmissionDto): Promise<void> {
    const reason = this.reason.value.trim();
    if (!reason || !item.etag) {
      return;
    }
    const etag = item.etag;
    await this.command(item, 'return', async () => {
      await firstValueFrom(this.staged.returnToSubmitter(item.id, etag, reason));
      this.snackBar.open('Returned to the submitter.', 'Ok', { duration: 6000 });
    });
  }

  /** Runs a command, then GETs the list again; a refusal is shown on its row and the list reloads too (a 412 is stale). */
  private async command(item: StagedSubmissionDto, action: 'discard' | 'approve' | 'return', run: () => Promise<void>): Promise<void> {
    if (this.isWorking()) {
      return;
    }
    this.isWorking.set(true);
    this.rowError.set(null);
    try {
      await run();
      this.cancelPanel();
      await this.reloadQuietly();
    } catch (error) {
      console.error(error);
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      this.rowError.set({ id: item.id, message: pendingErrorMessage(status, action) });
      if (status === 412 || status === 404) {
        this.cancelPanel();
        await this.reloadQuietly();
      }
    } finally {
      this.isWorking.set(false);
    }
  }

  protected async reloadQuietly(): Promise<void> {
    try {
      this.items.set(await firstValueFrom(this.staged.list()));
    } catch (error) {
      console.error(error);
    }
  }

  /** "Add all high-confidence": confirm, then one command; per-item outcomes are shown and the list is fetched again. */
  async addAllHighConfidence(): Promise<void> {
    const count = this.bulkCount();
    if (count === 0 || this.isWorking()) {
      return;
    }
    const confirmed = await firstValueFrom(this.dialog.open(ConfirmComponent, {
      data: { title: 'Add all high-confidence', question: addAllHighConfidenceQuestion(count) },
      disableClose: true,
      autoFocus: true
    }).afterClosed());
    if (confirmed?.result !== true) {
      return;
    }
    this.bulkTitles = new Map(this.items().map(item => [item.id, item.scraped?.title || item.submittedUrl]));
    this.isWorking.set(true);
    this.bulkRows.set(null);
    this.bulkMessage.set(null);
    try {
      const response = await firstValueFrom(this.staged.commitHighConfidence());
      const outcomes = response.body ?? [];
      this.bulkRows.set(bulkOutcomeRows(outcomes));
      this.bulkMessage.set(bulkSummary(outcomes));
      await this.reloadQuietly();
    } catch (error) {
      console.error(error);
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      this.bulkMessage.set(pendingErrorMessage(status, 'add'));
    } finally {
      this.isWorking.set(false);
    }
  }

  /** The title or URL of a bulk outcome row's item as it was listed before the command, else its id. */
  protected bulkLabel(row: BulkOutcomeRow): string {
    return this.bulkTitles.get(row.id) ?? row.id;
  }
}
