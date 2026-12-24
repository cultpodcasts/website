import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { firstValueFrom } from 'rxjs';
import { ambiguousCandidateFromPodcast } from '../ambiguous-name-candidate';
import { CurationSubmitService } from '../curation-submit.service';
import { isGuidText } from '../guid-text';
import { parseAmbiguousPodcastIds } from '../parse-ambiguous-podcast-ids';
import { ukDateTime } from '../pending-submissions.util';
import { Podcast } from '../podcast.interface';
import { resolveAmbiguousEditRows } from '../resolve-ambiguous-edit-rows';
import { SearchSuggestionsService } from '../search-suggestions.service';
import {
  PodcastMergeAction,
  PodcastMergePreview,
  PodcastMergePreviewService,
  PodcastMergeReason
} from './podcast-merge-preview.service';

export interface PodcastMergePreviewDialogData {
  /** The page's podcast: the one that would be kept. */
  podcastName: string;
}

/** Conflicts first: they are what stops a merge. */
const GROUPS: readonly { action: PodcastMergeAction; label: string }[] = [
  { action: 'Conflict', label: 'Conflicts' },
  { action: 'Merge', label: 'Merge' },
  { action: 'Move', label: 'Move' },
  { action: 'LeftBehind', label: 'Left behind' }
];

const REASONS: Record<PodcastMergeReason, string> = {
  Removed: 'The episode is removed.',
  HeldForApproval: 'The episode is held for approval.',
  SeveralMatches: 'Several episodes match it.',
  TargetRemoved: 'The matching episode is removed.',
  TargetHeldForApproval: 'The matching episode is held for approval.',
  DifferentSpotifyId: 'The two have different Spotify ids.',
  DifferentAppleId: 'The two have different Apple ids.',
  DifferentYouTubeId: 'The two have different YouTube ids.',
  SameTargetAsAnother: 'Another episode matches the same one.'
};

/** Stops a lookup when the curator closes the same-name picker, types again or closes the dialog. */
class Cancelled extends Error {}

/**
 * Admin preview of merging another podcast into this page's one (website #829, RPP #1921). Read only: there is no
 * merge action. Duplicate rows can share a name, so either side may open the same-name picker.
 */
@Component({
  selector: 'app-podcast-merge-preview-dialog',
  imports: [
    MatAutocompleteModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    ReactiveFormsModule
  ],
  templateUrl: './podcast-merge-preview-dialog.component.html',
  styleUrl: './podcast-merge-preview-dialog.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PodcastMergePreviewDialogComponent {
  readonly data = inject<PodcastMergePreviewDialogData>(MAT_DIALOG_DATA);
  private readonly curation = inject(CurationSubmitService);
  private readonly merges = inject(PodcastMergePreviewService);
  private readonly suggestions = inject(SearchSuggestionsService);
  private readonly dialog = inject(MatDialog);

  protected readonly sourceQuery = new FormControl<string>('', { nonNullable: true });
  protected readonly sourceText = signal('');
  protected readonly names = signal<string[]>([]);
  protected readonly isLoading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly preview = signal<PodcastMergePreview | null>(null);
  protected readonly ukDateTime = ukDateTime;
  protected readonly reasonText = (reason: PodcastMergeReason) => REASONS[reason] ?? reason;

  protected readonly groups = computed(() => {
    const episodes = this.preview()?.episodes ?? [];
    return GROUPS.map(g => ({ ...g, episodes: episodes.filter(e => e.action === g.action) }));
  });
  protected readonly postStateCount = computed(() => (this.preview()?.episodes ?? []).filter(e => e.hasPostState).length);

  private queryVersion = 0;
  /** Bumped by a new preview, a new query and closing the dialog: an older lookup is dropped. */
  private loadVersion = 0;

  constructor() {
    this.suggestions.preload();
    inject(DestroyRef).onDestroy(() => this.loadVersion++);
  }

  protected async onQuery(value: string): Promise<void> {
    this.sourceText.set(value);
    this.error.set(null);
    this.preview.set(null);
    this.loadVersion++;
    this.isLoading.set(false);
    const text = value.trim();
    const version = ++this.queryVersion;
    const found = text.length < 2 || isGuidText(text) ? [] : await this.suggestions.suggest(text, 10, 'podcast');
    if (version === this.queryVersion) {
      this.names.set([...new Set(found.map(row => row.value))]);
    }
  }

  async load(): Promise<void> {
    const source = this.sourceQuery.value.trim();
    if (!source || this.isLoading()) {
      return;
    }
    const version = ++this.loadVersion;
    this.isLoading.set(true);
    this.error.set(null);
    this.preview.set(null);
    try {
      const target = await this.find(this.data.podcastName, 'Choose the podcast to keep', version);
      const other = await this.find(source, 'Choose the podcast to merge in', version);
      if (target.id === other.id) {
        this.error.set('That is the same podcast.');
        return;
      }
      const result = await firstValueFrom(this.merges.get(target.id!, other.id!));
      if (version === this.loadVersion) {
        this.preview.set(result);
      }
    } catch (error) {
      if (version === this.loadVersion && !(error instanceof Cancelled)) {
        console.error(error);
        this.error.set(previewErrorMessage(error));
      }
    } finally {
      if (version === this.loadVersion) {
        this.isLoading.set(false);
      }
    }
  }

  /** The podcast for a name or id; a shared name (409 with ids) opens the picker. */
  private async find(identifier: string, pickerTitle: string, version: number): Promise<Podcast> {
    const current = <T>(value: T): T => {
      if (version !== this.loadVersion) {
        throw new Cancelled();
      }
      return value;
    };
    try {
      return current(await firstValueFrom(this.curation.getPodcast(identifier)));
    } catch (error) {
      current(undefined);
      if (!(error instanceof HttpErrorResponse)) {
        throw error;
      }
      const ids = error.status === 409 ? parseAmbiguousPodcastIds(error.error) : undefined;
      if (!ids) {
        throw new Error(error.status === 404 ? `No podcast found for “${identifier}”.` : `Could not read “${identifier}”.`);
      }
      const outcome = await resolveAmbiguousEditRows<Podcast>(
        ids,
        // A stale row fails the set, so the picker never opens for an abandoned lookup.
        async id => current(await firstValueFrom(this.curation.getPodcast(id))),
        this.dialog,
        identifier,
        { toCandidate: ambiguousCandidateFromPodcast, title: pickerTitle, itemNounPlural: 'podcasts' }
      );
      current(undefined);
      if (outcome.kind === 'cancelled') {
        throw new Cancelled();
      }
      if (outcome.kind !== 'picked') {
        throw new Error(`Could not read “${identifier}”.`);
      }
      return outcome.row;
    }
  }
}

export function previewErrorMessage(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) {
    return error instanceof Error ? error.message : 'The preview could not be loaded.';
  }
  // Only a refused request carries a message written for the curator; other bodies read "Error" or "Forbidden".
  const message = (error.error as { error?: unknown } | null)?.error;
  if ((error.status === 400 || error.status === 404) && typeof message === 'string' && message) {
    return message;
  }
  if (error.status === 401 || error.status === 403) {
    return 'The merge preview needs the admin permission.';
  }
  return 'The preview could not be loaded.';
}
