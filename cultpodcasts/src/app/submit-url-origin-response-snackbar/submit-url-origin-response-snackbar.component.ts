import { Component, Inject, ChangeDetectionStrategy, signal } from '@angular/core';
import { MAT_SNACK_BAR_DATA, MatSnackBar, MatSnackBarRef } from '@angular/material/snack-bar';
import { SubmitUrlOriginSuccessResponse } from '../submit-url-origin-success-response.interface';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { EditEpisodeDialogComponent } from '../edit-episode-dialog/edit-episode-dialog.component';
import { Router } from '@angular/router';
import { AddPodcastDialogComponent } from '../add-podcast-dialog/add-podcast-dialog.component';
import { MatIconModule } from '@angular/material/icon';
import { ApplePodcastsSvgComponent } from "../apple-podcasts-svg/apple-podcasts-svg.component";
import { EditEpisodeDialogResponse } from '../edit-episode-dialog-response.interface';
import { episodeEditResultMessage, socialRetractFailureMessage } from '../social-retract-result';
import { isNonPodcastPlayableKind } from '../catalogue-playable-kind.enum';
import { canReviewSubmittedEpisode, postSubmitEpisodeDialogForActor, submittedCataloguePlayableReview } from '../submit-ingest-ux';
import { applyTransferredPodcastKindClose } from '../catalogue-links';
import { EditPodcastDialogResponse } from '../edit-podcast-dialog-response.interface';
import { EditableCataloguePlayableKind, navigateToCataloguePlayableReviewList, openCataloguePlayableEditDialog, playableEditResultMessage } from '../catalogue-playable-edit';
import { catalogueSubmitOutcomePhrase, contentKindLabel } from '../content-kind-label';
import { submitEpisodeServiceIconRows, type SubmitEpisodeServiceIconRow } from '../submit-episode-service-icons';

const medium = 15 * 1000;
const long = 30 * 1000;

export interface SubmitUrlOriginResponseSnackbarData {
  existingPodcast: boolean;
  response: SubmitUrlOriginSuccessResponse;
  roles?: readonly string[];
  /** Hub submit: the outlet / show the URL was sent to (legacy; Review now goes to `/episodes`). */
  parentName?: string;
  /** A staged Add says this instead of the submit wording (#965). */
  headline?: string;
}

@Component({
  selector: 'app-submit-url-origin-response-snackbar',
  imports: [
    MatIconModule,
    ApplePodcastsSvgComponent
  ],
  templateUrl: './submit-url-origin-response-snackbar.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './submit-url-origin-response-snackbar.component.sass'
})

export class SubmitUrlOriginResponseSnackbarComponent {
  readonly actionText = signal("Ok");
  readonly showReviewButton = signal(false);
  readonly existingPodcast: boolean;
  readonly serviceIconRows: SubmitEpisodeServiceIconRow[];
  readonly catalogueKindLabel: string | null;
  readonly catalogueOutcomePhrase: string;
  /** News report / TV episode / film Review + Edit target (Curator, playable guid, created or existing). */
  readonly cataloguePlayable: { kind: EditableCataloguePlayableKind; playableId: string } | null;
  constructor(
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private router: Router,
    public snackBarRef: MatSnackBarRef<SubmitUrlOriginResponseSnackbarComponent>,
    @Inject(MAT_SNACK_BAR_DATA) public data: SubmitUrlOriginResponseSnackbarData) {
    this.existingPodcast = data.existingPodcast;
    this.serviceIconRows = submitEpisodeServiceIconRows(data.response.episodeDetails);
    this.catalogueKindLabel = isNonPodcastPlayableKind(data.response.contentKind)
      ? contentKindLabel(data.response.contentKind)
      : null;
    this.catalogueOutcomePhrase = catalogueSubmitOutcomePhrase(data.response.episode);
    const episodeDialog = postSubmitEpisodeDialogForActor(data.roles, data.response.episode);
    const canReview = canReviewSubmittedEpisode(
      data.response.podcastId,
      data.response.episodeId,
      data.response.contentKind
    );
    this.cataloguePlayable = submittedCataloguePlayableReview(data.roles, data.response);
    const catalogue = this.cataloguePlayable;
    if (catalogue) {
      this.actionText.set("Edit");
      this.showReviewButton.set(true);
      snackBarRef.onAction().subscribe(() => this.editSubmittedPlayable(catalogue.kind, catalogue.playableId));
    } else if (episodeDialog !== 'none' && canReview) {
      this.actionText.set("Edit");
      this.showReviewButton.set(true);
      snackBarRef.onAction().subscribe(() => {
        this.editSubmittedEpisode(
          data.response.podcastId!,
          data.response.episodeId!,
          episodeDialog === 'add-episode',
          data.response.podcast === "Created"
        )
      });
    }
  }

  editSubmittedEpisode(podcastId: string, episodeId: string, isNewEpisode: boolean, isNewPodcast: boolean) {
    const dialogRef = this.dialog.open<EditEpisodeDialogComponent, any, EditEpisodeDialogResponse>(
      EditEpisodeDialogComponent, {
        data: isNewEpisode
          ? { podcastIdentifier: podcastId, episodeId: episodeId, isNewEpisode, isNewPodcast }
          : { podcastIdentifier: podcastId, episodeId: episodeId },
        disableClose: true,
        autoFocus: true,
        width: '90%'
      });
    dialogRef.afterClosed().subscribe(async result => {
      if (!result) {
        return;
      }
      if (result.isNewPodcast) {
        // The episode left the podcast and its new page is open: the podcast is still set up, over that page.
        const moved = !!(result.movedToFilm || result.movedToPodcast || result.movedToTvShow
          || result.attachedAsTrailer || result.attachedAsTvShowTrailer);
        const podcastDialog = this.dialog.open<AddPodcastDialogComponent, unknown, EditPodcastDialogResponse>(
          AddPodcastDialogComponent,
          {
            data: {
              podcastName: result.podcastName,
              podcastId: result.podcastId!,
              defaultSubjectFromEpisode: result.defaultSubjectFromEpisode,
              forceBypassShortEpisodeChecking: result.forceBypassShortEpisodeChecking,
              episodeId: episodeId,
              episodeLangUnset: result.episodeLangUnset,
              defaultLanguageFromDetection: this.data.response.defaultLanguageFromDetection === true
            },
            disableClose: true,
            autoFocus: true,
            width: '90%',
            closeOnNavigation: !moved
          }
        );
        podcastDialog.afterClosed().subscribe(async podcastResult => {
          const slug = (result.podcastName as string | undefined)?.trim() || '';
          if (applyTransferredPodcastKindClose(podcastResult, slug, this.snackBar, this.router)) {
            return;
          }
          if (moved) {
            // Closed without saving: nothing happened, so say nothing.
            if (podcastResult?.updated || podcastResult?.noChange) {
              this.snackBar.open(podcastResult.updated ? 'Podcast updated' : 'Podcast unchanged', 'Ok', { duration: medium });
            }
            return;
          }
          let message: string;
          if (!podcastResult?.updated) {
            if (result.updated) {
              message = socialRetractFailureMessage(result.response)
                ?? "Episode updated. Podcast unchanged";
            } else {
              message = "Episode unchanged. Podcast unchanged";
            }
          } else {
            if (result.updated) {
              message = socialRetractFailureMessage(result.response)
                ?? "Episode updated. Podcast updated";
            } else {
              message = "Episode unchanged. Podcast updated";
            }
            if (podcastResult?.response && 'failureIndexingEpisodes' in podcastResult.response
              && podcastResult.response.failureIndexingEpisodes) {
              message += ". Some episodes failed to index";
            }
            if (podcastResult?.response && 'failureDeletingFromIndex' in podcastResult.response
              && podcastResult.response.failureDeletingFromIndex) {
              message += ". Some episodes failed to delete from index";
            }
          }
          let podcastSnackBarRef = this.snackBar.open(message, "Review", { duration: medium });
          podcastSnackBarRef.onAction().subscribe(async () => await this.navigateToEpisodeReview(podcastId, episodeId));
        });
      } else {
        const message = episodeEditResultMessage(result);
        if (message) {
          const snackBarRef = this.snackBar.open(message, "Review", { duration: result?.updated ? long : medium });
          snackBarRef.onAction().subscribe(async () => await this.navigateToEpisodeReview(podcastId, episodeId));
        }
      }
    });
  }

  action() {
    this.snackBarRef.dismissWithAction();
  }

  async review() {
    this.snackBarRef.dismiss();
    if (this.cataloguePlayable) {
      await navigateToCataloguePlayableReviewList(this.router, this.cataloguePlayable.playableId);
      return;
    }
    if (!canReviewSubmittedEpisode(
      this.data.response.podcastId,
      this.data.response.episodeId,
      this.data.response.contentKind
    )) {
      return;
    }
    await this.navigateToEpisodeReview(this.data.response.podcastId!, this.data.response.episodeId!);
  }

  private async navigateToEpisodeReview(podcastId: string, episodeId: string) {
    // RPP #1484: after an overwrite, review the hidden split-off alongside the overwritten episode.
    const splitOffId = this.data.response.splitOffEpisodeId;
    const ids = [`${podcastId}/${episodeId}`];
    if (splitOffId && splitOffId !== episodeId) {
      ids.push(`${podcastId}/${splitOffId}`);
    }
    await this.router.navigate(["/episodes", JSON.stringify(ids)])
  }

  /** News report / TV episode / film: open its edit dialog, then Review on `/episodes` for remove-then-delete. */
  editSubmittedPlayable(kind: EditableCataloguePlayableKind, playableId: string) {
    openCataloguePlayableEditDialog(
      this.dialog,
      kind,
      playableId,
      this.data.response.defaultLanguageFromDetection === true
    ).afterClosed().subscribe(result => {
      const message = playableEditResultMessage(kind, result);
      if (!message) {
        return;
      }
      const ref = this.snackBar.open(message, "Review", { duration: result?.updated ? long : medium });
      ref.onAction().subscribe(async () =>
        await navigateToCataloguePlayableReviewList(this.router, playableId));
    });
  }
}
