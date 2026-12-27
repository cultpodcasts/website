import { Component, ChangeDetectionStrategy, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { EpisodePost } from '../episode-post.interface';
import { CurationSubmitService } from '../curation-submit.service';
import { staleKeepListMessage } from '../youtube-keep-list';
import { bindTabBusy } from '../bind-tab-busy';

@Component({
  selector: 'app-edit-episode-send',
  imports: [MatDialogModule, MatProgressSpinnerModule, MatButtonModule],
  templateUrl: './edit-episode-send.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './edit-episode-send.component.sass'
})
export class EditEpisodeSendComponent {
  readonly isSending = signal(true);
  readonly sendError = signal(false);
  /** The API's reason for a 400 (e.g. a split-off review rule, RPP #1484), shown instead of the generic error. */
  readonly errorMessage = signal<string | null>(null);

  constructor(
    private dialogRef: MatDialogRef<EditEpisodeSendComponent>,
    private curationSubmit: CurationSubmitService) {
    bindTabBusy(this.isSending);
  }

  public submit(podcastId: string, episodeId: string, changes: EpisodePost) {
    this.curationSubmit.patchEpisode(podcastId, episodeId, changes).subscribe({
      next: resp => {
        this.dialogRef.close({ updated: true, response: resp.body });
      },
      error: e => {
        this.isSending.set(false);
        this.sendError.set(true);
        const keepList = e?.status === 409 ? staleKeepListMessage(e, 'episode') : null;
        const message = e?.status === 400 ? e?.error?.message : keepList;
        this.errorMessage.set(typeof message === 'string' && message.trim() ? message : null);
        console.error(e);
      }
    });
  }

  close() {
    this.dialogRef.close({ updated: false });
  }
}
