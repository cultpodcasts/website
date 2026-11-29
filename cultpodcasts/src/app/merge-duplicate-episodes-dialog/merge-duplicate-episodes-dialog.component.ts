import { ChangeDetectionStrategy, Component, Inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { firstValueFrom } from 'rxjs';
import { CurationSubmitService } from '../curation-submit.service';
import {
  MergeDuplicateEpisodesDialogClose,
  MergeDuplicateEpisodesDialogData,
  EpisodeMergeResponse
} from '../episode-merge.interface';
import { GUID_PATTERN } from '../guid-text';

/** Pull every GUID-shaped token from free text (comma, space, newline, or semicolon separated). */
export function parseGuidTokens(text: string): string[] {
  // GUID_PATTERN is anchored (^…$); strip anchors so we can find tokens inside free text.
  const token = new RegExp(GUID_PATTERN.source.replace(/^\^/, '').replace(/\$$/, ''), 'gi');
  const matches = text.match(token) ?? [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const match of matches) {
    const id = match.toLowerCase();
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

/**
 * Source episode ids to send: GUID tokens from the field, excluding the target.
 * Returns a curator-facing error when nothing valid remains.
 */
export function sourceEpisodeIdsFromText(
  text: string,
  targetEpisodeId: string
): { ids: string[]; error: string | null } {
  const target = targetEpisodeId.trim().toLowerCase();
  const tokens = parseGuidTokens(text);
  if (tokens.length === 0) {
    return { ids: [], error: 'Paste one or more episode ids from this podcast.' };
  }
  const ids = tokens.filter(id => id !== target);
  if (ids.length === 0) {
    return { ids: [], error: 'Source ids must be other episodes in this podcast, not this one.' };
  }
  return { ids, error: null };
}

/**
 * Confirms and sends the curator "Merge duplicates" command: one or more same-podcast source episode ids
 * into the path target (RPP #1471). CQRS: 202 is a command outcome; the editor GETs the target afterward.
 */
@Component({
  selector: 'app-merge-duplicate-episodes-dialog',
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    ReactiveFormsModule
  ],
  templateUrl: './merge-duplicate-episodes-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './merge-duplicate-episodes-dialog.component.sass'
})
export class MergeDuplicateEpisodesDialogComponent {
  readonly sources = new FormControl<string>('', { nonNullable: true });
  readonly isSending = signal(false);
  readonly error = signal<string | null>(null);

  constructor(
    private dialogRef: MatDialogRef<MergeDuplicateEpisodesDialogComponent, MergeDuplicateEpisodesDialogClose>,
    @Inject(MAT_DIALOG_DATA) public data: MergeDuplicateEpisodesDialogData,
    private curationSubmit: CurationSubmitService
  ) {}

  canSend(): boolean {
    if (this.isSending()) {
      return false;
    }
    return sourceEpisodeIdsFromText(this.sources.value, this.data.episodeId).ids.length > 0;
  }

  async merge(): Promise<void> {
    const parsed = sourceEpisodeIdsFromText(this.sources.value, this.data.episodeId);
    if (parsed.error || parsed.ids.length === 0) {
      this.error.set(parsed.error ?? 'Paste one or more episode ids from this podcast.');
      return;
    }
    this.isSending.set(true);
    this.error.set(null);
    try {
      const resp = await firstValueFrom(
        this.curationSubmit.postEpisodeMerge(this.data.podcastId, this.data.episodeId, {
          sourceEpisodeIds: parsed.ids
        })
      );
      const outcome = resp.body as EpisodeMergeResponse | null;
      if (resp.status === 202) {
        this.dialogRef.close({
          merged: true,
          targetEpisodeId: outcome?.targetEpisodeId ?? this.data.episodeId,
          mergedSourceEpisodeIds: outcome?.mergedSourceEpisodeIds ?? parsed.ids
        });
        return;
      }
      this.isSending.set(false);
      this.error.set('Unexpected response while merging episodes.');
    } catch (e) {
      this.isSending.set(false);
      this.error.set(mergeDuplicateErrorMessage(e as HttpErrorResponse));
      console.error(e);
    }
  }

  cancel(): void {
    this.dialogRef.close({ merged: false });
  }
}

export function mergeDuplicateErrorMessage(e: HttpErrorResponse): string {
  const body = e.error as EpisodeMergeResponse | { error?: string } | null | undefined;
  switch (e.status) {
    case 409:
      return body?.error ?? 'A service link already differs between the target and a source episode.';
    case 400:
      return body?.error ?? 'Those episodes cannot be merged into this one.';
    case 404:
      return 'An episode was not found in this podcast. Sources already merged return not found.';
    case 500:
      if (body && 'failureIndexing' in body && body.failureIndexing) {
        const guidance =
          'Search indexing failed part-way through. Sources were kept — send again to resume.';
        return body.error ? `${body.error} ${guidance}` : guidance;
      }
      return body?.error ?? 'An error occurred merging episodes. Sending again may resume.';
    default:
      return 'An error occurred merging episodes. Sending again may resume.';
  }
}
