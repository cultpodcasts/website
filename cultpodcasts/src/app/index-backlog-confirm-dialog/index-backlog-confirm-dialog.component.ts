import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { firstValueFrom } from 'rxjs';
import { environment } from './../../environments/environment';
import { AUTH_SCOPE } from '../auth.interceptor';
import { IndexBacklogConfirmResult, IndexBacklogPreviewResponse } from '../index-podcast-response.interface';
import { bindTabBusy } from '../bind-tab-busy';

export type IndexBacklogConfirmDialogData = { podcastName: string };

/** `{ requirePreview }` on Index backlog; `false` on Cancel (Close and Escape close with no result). */
export type IndexBacklogConfirmDialogResult = IndexBacklogConfirmResult | false;

/**
 * Admin confirmation before a podcast backlog index. Asks the dry-run
 * `GET /podcast/index/{name}/backlog/preview` how many episodes the full walk would ingest and shows the count.
 * Closes with `{ requirePreview }` only when the admin picks Index backlog (`requirePreview` is true when the count
 * returned `previewExpiresUtc`); Cancel closes `false`, Close and Escape close without a result.
 * A failed count that is not terminal (504 timeout, 500, network) still offers Index backlog: the count is the same
 * full-catalogue walk as the index, so a podcast too big to count may only index over repeated runs.
 * Only 400 (cannot be indexed) and 404 (not found) leave Close alone.
 * Nothing is indexed here (cultpodcasts/RedditPodcastPoster#1433 / website#745).
 */
@Component({
  selector: 'app-index-backlog-confirm-dialog',
  imports: [MatDialogModule, MatProgressSpinnerModule, MatButtonModule],
  templateUrl: './index-backlog-confirm-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class IndexBacklogConfirmDialogComponent {
  private readonly http = inject(HttpClient);
  private readonly dialogRef = inject<MatDialogRef<IndexBacklogConfirmDialogComponent, IndexBacklogConfirmDialogResult>>(MatDialogRef);
  private readonly data = inject<IndexBacklogConfirmDialogData>(MAT_DIALOG_DATA);

  readonly podcastName = this.data.podcastName;
  readonly isCounting = signal(true);
  readonly preview = signal<IndexBacklogPreviewResponse | null>(null);
  readonly errorMessage = signal<string | null>(null);
  /** True when the count failed in a way that does not stop the index (504, 500, network): offer Index backlog anyway. */
  readonly countUnavailable = signal(false);

  /** True when at least one episode would be ingested, or the count is unavailable but indexing is still allowed. */
  readonly canConfirm = computed(() => (this.preview()?.newEpisodeCount ?? 0) > 0 || this.countUnavailable());

  /** "12 new episodes" / "1 new episode". */
  readonly newEpisodesLabel = computed(() => {
    const n = this.preview()?.newEpisodeCount ?? 0;
    return `${n} new episode${n === 1 ? '' : 's'}`;
  });

  /** Confirm-by deadline from `previewExpiresUtc` (UTC), empty when the hand-off was not kept. */
  readonly confirmByLabel = computed(() => formatPreviewExpiresUtc(this.preview()?.previewExpiresUtc));

  constructor() {
    bindTabBusy(this.isCounting);
    void this.load();
  }

  private async load(): Promise<void> {
    const url = new URL(
      `/podcast/index/${encodeURIComponent(this.podcastName)}/backlog/preview`,
      environment.api
    ).toString();
    try {
      const preview = await firstValueFrom(
        this.http.get<IndexBacklogPreviewResponse>(url, {
          context: new HttpContext().set(AUTH_SCOPE, 'admin')
        })
      );
      this.preview.set(preview);
    } catch (e) {
      this.errorMessage.set(previewErrorMessage(e));
      this.countUnavailable.set(isCountUnavailable(e));
    } finally {
      this.isCounting.set(false);
    }
  }

  /**
   * Closes with `requirePreview: true` only when the dry run kept a hand-off (`previewExpiresUtc`): the index must then
   * save that preview's episodes or answer 409 `previewExpired`, never silently run the slow full walk. When the count
   * was unavailable there is no hand-off, so `requirePreview` is false and the function discovers for itself.
   */
  confirm() {
    this.dialogRef.close({ requirePreview: !!this.preview()?.previewExpiresUtc });
  }

  cancel() {
    this.dialogRef.close(false);
  }
}

/** 400 and 404 are terminal: the podcast cannot be indexed or is not there. Any other failure leaves indexing allowed. */
export function isCountUnavailable(e: unknown): boolean {
  const status = e instanceof HttpErrorResponse ? e.status : undefined;
  return status !== 400 && status !== 404;
}

/** Prefer the Api's rejection `message` when present; otherwise status-based fallback copy (website#745). */
export function previewErrorMessage(e: unknown): string {
  const apiMessage = httpErrorMessage(e);
  if (apiMessage) {
    return apiMessage;
  }
  const status = e instanceof HttpErrorResponse ? e.status : undefined;
  switch (status) {
    case 400:
      return 'This podcast cannot be indexed: it is removed or not set to index all episodes.';
    case 404:
      return 'Podcast not found.';
    case 504:
      return 'Counting the episodes ran out of time.';
    default:
      return 'The episodes could not be counted.';
  }
}

/** `error.message` from an HttpErrorResponse JSON body, when it is a non-empty string. */
export function httpErrorMessage(e: unknown): string | undefined {
  if (!(e instanceof HttpErrorResponse)) {
    return undefined;
  }
  const body: unknown = e.error;
  if (!body || typeof body !== 'object') {
    return undefined;
  }
  const message = (body as { message?: unknown }).message;
  return typeof message === 'string' && message.trim().length > 0 ? message : undefined;
}

/** Human UTC deadline for confirming a kept preview (website#745). Accepts Date or ISO string (specs without JsonDateInterceptor). */
export function formatPreviewExpiresUtc(expires: Date | string | undefined): string | null {
  if (expires == null) {
    return null;
  }
  const date = expires instanceof Date ? expires : new Date(expires);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const iso = date.toISOString().replace(/\.\d{3}Z$/, 'Z');
  return `${iso.replace('T', ' ').replace('Z', ' UTC')}`;
}
