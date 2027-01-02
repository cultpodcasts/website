import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import type { StagedSubmissionCommitOutcomeDto } from '@cultpodcasts/contracts';
import { firstValueFrom } from 'rxjs';
import { AuthServiceWrapper } from './auth-service-wrapper.class';
import { SubmitUrlOriginResponseSnackbarComponent } from './submit-url-origin-response-snackbar/submit-url-origin-response-snackbar.component';
import {
  AddStagedSubmissionDialogComponent,
  AddStagedSubmissionDialogData,
  AddStagedSubmissionDialogResult
} from './add-staged-submission-dialog/add-staged-submission-dialog.component';
import type { StagedSubmitAcknowledgement } from './staged-submission.interface';
import {
  committedMessage,
  committedSubmitResponse,
  pendingSavedMessage,
  STAGED_KIND_OPTIONS,
  SUBMITTED_FOR_REVIEW_MESSAGE
} from './staged-submission.util';

/**
 * Opens the staged Add dialog for a staged submit and says what happened when it closes. Close keeps the item pending
 * and offers Resume, which opens the dialog again on the same item (a fresh GET, so the ETag is current).
 * The pending page (#757) and the discovery outcome links open the same dialog through `open`.
 */
@Injectable({ providedIn: 'root' })
export class StagedSubmissionLauncher {
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private roles: readonly string[] = [];

  constructor() {
    inject(AuthServiceWrapper).roles.pipe(takeUntilDestroyed()).subscribe(roles => this.roles = roles);
  }

  /** Says what was added. A Curator gets the direct submit's Review and Edit when the outcome names the item (#965). */
  announceAdded(outcome: StagedSubmissionCommitOutcomeDto | undefined, message: string): void {
    const response = committedSubmitResponse(outcome);
    if (response && this.roles.includes('Curator')) {
      this.snackBar.openFromComponent(SubmitUrlOriginResponseSnackbarComponent, {
        duration: 10000,
        data: { existingPodcast: false, response, roles: this.roles, headline: message }
      });
      return;
    }
    this.snackBar.open(message, 'Ok', { duration: 8000 });
  }

  /** A Curator confirms the kind and parent now; anyone else is told the link waits for a curator. */
  async afterStagedSubmit(ack: StagedSubmitAcknowledgement, isCurator: boolean): Promise<void> {
    if (!isCurator) {
      this.snackBar.open(SUBMITTED_FOR_REVIEW_MESSAGE, 'Ok', { duration: 5000 });
      return;
    }
    await this.open(ack.staged.id);
  }

  /** Opens the dialog on the item; resolves with how it closed (undefined when dismissed) so a list can reload. */
  async open(stagedId: string): Promise<AddStagedSubmissionDialogResult | undefined> {
    const result = await firstValueFrom(
      this.dialog.open<AddStagedSubmissionDialogComponent, AddStagedSubmissionDialogData, AddStagedSubmissionDialogResult>(
        AddStagedSubmissionDialogComponent,
        { data: { stagedId }, disableClose: true, autoFocus: true, width: '90%', maxWidth: '640px' }
      ).afterClosed()
    );
    if (!result) {
      return undefined;
    }
    if (result.result === 'committed') {
      const label = STAGED_KIND_OPTIONS.find(option => option.kind === result.outcome?.kind)?.label ?? 'Item';
      this.announceAdded(result.outcome, committedMessage(result.outcome, label));
    } else if (result.result === 'discarded') {
      this.snackBar.open('Discarded.', 'Ok', { duration: 4000 });
    } else {
      const saved = pendingSavedMessage();
      this.snackBar.open(`${saved.message}`, saved.action, { duration: 15000 })
        .onAction()
        .subscribe(() => void this.open(result.stagedId));
    }
    return result;
  }
}
