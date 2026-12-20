import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { EpisodeUpdateService } from '../episode-update.service';
import {
  parseTweetReference,
  type UntweetFallbackData,
  type UntweetFallbackResult,
  xStatusDeleteUrl
} from './untweet-fallback.util';

export const UNTWEET_FALLBACK_QUOTA_MESSAGE =
  'X refused to delete the tweet because the API quota is used up (too many requests).';
export const UNTWEET_FALLBACK_FAILED_MESSAGE = 'X returned an error when we tried to delete the tweet.';

/**
 * Opens the Delete manually dialog. Focus starts on the heading, the description is announced, and click-away is
 * off so a half-finished confirmation is not lost (RPP#1936).
 */
export function openUntweetFallbackDialog(dialog: MatDialog, data: UntweetFallbackData) {
  return dialog.open<UntweetFallbackDialogComponent, UntweetFallbackData, UntweetFallbackResult>(
    UntweetFallbackDialogComponent,
    {
      data,
      disableClose: true,
      autoFocus: '#untweet-fallback-title',
      restoreFocus: true,
      ariaDescribedBy: 'untweet-fallback-desc'
    }
  );
}

/**
 * Shown when un-tweeting failed because X blocked the delete (quota or an X error): the tweeted flag was left set.
 * The curator deletes the post on X by hand, confirms it is gone, then marks the item un-tweeted without calling X.
 * The confirmation gates the button because the hourly auto-poster would re-post a live tweet once the flag is clear.
 */
@Component({
  selector: 'app-untweet-fallback-dialog',
  imports: [MatDialogModule, MatButtonModule, MatProgressSpinnerModule],
  templateUrl: './untweet-fallback-dialog.component.html',
  styleUrl: './untweet-fallback-dialog.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class UntweetFallbackDialogComponent {
  readonly data = inject<UntweetFallbackData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<UntweetFallbackDialogComponent, UntweetFallbackResult>>(MatDialogRef);
  private readonly episodeUpdate = inject(EpisodeUpdateService);

  readonly isMarking = signal(false);
  readonly isInError = signal(false);
  readonly confirmed = signal(false);
  readonly pasted = signal('');

  readonly reason =
    this.data.tweetDeleteFailure === 'TooManyRequests' ? UNTWEET_FALLBACK_QUOTA_MESSAGE : UNTWEET_FALLBACK_FAILED_MESSAGE;
  readonly hasStoredId = this.data.tweetPostId != null;

  /** The id to delete: the stored one, else whatever valid reference the curator pasted. */
  readonly postId = computed(() => this.data.tweetPostId ?? parseTweetReference(this.pasted()));
  readonly deleteUrl = computed(() => {
    const id = this.postId();
    return id ? xStatusDeleteUrl(id) : null;
  });
  readonly pasteInvalid = computed(() => this.pasted().trim() !== '' && parseTweetReference(this.pasted()) === null);

  setPasted(event: Event) {
    this.pasted.set((event.target as HTMLInputElement).value);
  }

  setConfirmed(event: Event) {
    this.confirmed.set((event.target as HTMLInputElement).checked);
  }

  close() {
    this.dialogRef.close({ closed: true });
  }

  /** PATCH `{ markUnTweeted: true }` then GET: the dialog hands back the GET body, never the PATCH response. */
  async markAsUnTweeted() {
    if (this.isMarking() || !this.confirmed()) {
      return;
    }
    this.isMarking.set(true);
    this.isInError.set(false);
    try {
      const episode = await this.episodeUpdate.fetchEpisode(this.data.episodeId);
      const refreshed = await this.episodeUpdate.markUnTweeted(episode);
      this.dialogRef.close({ markedUnTweeted: true, episode: refreshed });
    } catch {
      this.isInError.set(true);
    } finally {
      this.isMarking.set(false);
    }
  }
}
