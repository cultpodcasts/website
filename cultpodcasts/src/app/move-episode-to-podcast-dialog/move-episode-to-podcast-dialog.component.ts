import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { CurationSubmitService } from '../curation-submit.service';
import {
  EpisodePodcastMoveRequest,
  EpisodePodcastMoveResponse,
  MoveEpisodeToPodcastDialogClose,
  MoveEpisodeToPodcastDialogData
} from '../episode-podcast-move.interface';
import { SearchSuggestionsService } from '../search-suggestions.service';
import { isGuidText } from '../guid-text';
import { bindTabBusy } from '../bind-tab-busy';

/**
 * Admin "Move to podcast": re-parents one episode under another podcast (same guid / shortId). RPP #1670.
 * Target is an existing podcast by name (suggestions) or a pasted podcast id.
 */
@Component({
  selector: 'app-move-episode-to-podcast-dialog',
  imports: [
    MatAutocompleteModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    ReactiveFormsModule
  ],
  templateUrl: './move-episode-to-podcast-dialog.component.html',
  styleUrl: './move-episode-to-podcast-dialog.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class MoveEpisodeToPodcastDialogComponent {
  private readonly dialogRef =
    inject<MatDialogRef<MoveEpisodeToPodcastDialogComponent, MoveEpisodeToPodcastDialogClose>>(MatDialogRef);
  private readonly curationSubmit = inject(CurationSubmitService);
  private readonly suggestions = inject(SearchSuggestionsService);
  readonly data = inject<MoveEpisodeToPodcastDialogData>(MAT_DIALOG_DATA);

  readonly podcastQuery = new FormControl<string>('', { nonNullable: true });
  readonly podcasts = signal<string[]>([]);
  private readonly queryValue = toSignal(this.podcastQuery.valueChanges, { initialValue: this.podcastQuery.value });
  readonly isPodcastId = computed(() => isGuidText(this.queryValue().trim()));
  readonly hasInvalidName = computed(() => !this.isPodcastId() && this.queryValue().includes('/'));
  readonly request = computed<EpisodePodcastMoveRequest | null>(() => this.buildRequest());
  readonly isSending = signal(false);
  readonly error = signal<string | null>(null);
  private queryVersion = 0;

  constructor() {
    bindTabBusy(this.isSending);
    this.suggestions.preload();
  }

  async onPodcastQuery(value: string): Promise<void> {
    const text = value.trim();
    this.error.set(null);
    const version = ++this.queryVersion;
    const found = text.length < 2 || isGuidText(text) ? [] : await this.suggestions.suggest(text, 10, 'podcast');
    if (version === this.queryVersion) {
      this.podcasts.set([...new Set(found.map(row => row.value))]);
    }
  }

  private buildRequest(): EpisodePodcastMoveRequest | null {
    const text = this.queryValue().trim();
    if (text.length === 0 || this.hasInvalidName()) {
      return null;
    }
    if (this.isPodcastId()) {
      if (text.toLowerCase() === this.data.podcastId.toLowerCase()) {
        return null;
      }
      return { targetPodcastId: text.toLowerCase() };
    }
    if (text.localeCompare(this.data.podcastName.trim(), undefined, { sensitivity: 'accent' }) === 0) {
      return null;
    }
    return { targetPodcastName: text };
  }

  move(): void {
    const body = this.request();
    if (this.isSending() || !body) {
      return;
    }
    this.isSending.set(true);
    this.error.set(null);
    this.curationSubmit.postEpisodeToPodcast(this.data.podcastId, this.data.episodeId, body).subscribe({
      next: resp => {
        const outcome = resp.body as EpisodePodcastMoveResponse | null;
        this.dialogRef.close({
          moved: true,
          targetPodcastId: outcome?.targetPodcastId ?? body.targetPodcastId,
          targetPodcastName: outcome?.targetPodcastName ?? body.targetPodcastName,
          episodeId: outcome?.episodeId ?? this.data.episodeId,
          sitePath: outcome?.sitePath ?? undefined
        });
      },
      error: (e: HttpErrorResponse) => {
        this.isSending.set(false);
        this.error.set(moveToPodcastErrorMessage(e));
      }
    });
  }

  cancel(): void {
    this.dialogRef.close({ moved: false });
  }
}

export function moveToPodcastErrorMessage(e: HttpErrorResponse): string {
  const body = e.error as EpisodePodcastMoveResponse | { error?: string } | string | null;
  if (typeof body === 'string' && body.trim()) {
    return body;
  }
  if (body && typeof body === 'object') {
    const message = 'error' in body && typeof body.error === 'string' ? body.error : undefined;
    if (message?.trim()) {
      return message;
    }
  }
  if (e.status === 409) {
    return 'Several podcasts have this name. Pick the podcast by id.';
  }
  if (e.status === 404) {
    return 'Podcast or episode not found.';
  }
  if (e.status === 500 && body && typeof body === 'object' && 'failureIndexing' in body && body.failureIndexing) {
    return 'Search indexing failed. Try Move to podcast again.';
  }
  return 'Unable to move episode to that podcast.';
}
