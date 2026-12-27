import { isPlatformBrowser } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, PLATFORM_ID, inject, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { bindTabBusy } from '../bind-tab-busy';
import { ConfirmComponent } from '../confirm/confirm.component';
import { ukDateTime } from '../pending-submissions.util';
import { StagedSubmissionLauncher } from '../staged-submission-launcher.service';
import { SignedOutPreviewComponent } from './signed-out-preview.component';
import { SignedOutPreviews } from './signed-out-previews.service';
import { SignedOutPromoteOutcome, SignedOutQueueService, SignedOutSubmission } from './signed-out-queue.service';

const UNAVAILABLE = 'The signed-out queue is unavailable. Try again later.';

/**
 * Links sent by signed-out callers, on the pending page for curators (website #825, Api#353). The URL is anonymous
 * input, so it is a link only when it is http or https. A 404 from the list means there is no queue: show nothing.
 */
@Component({
  selector: 'app-signed-out-queue',
  imports: [MatButtonModule, MatProgressBarModule, SignedOutPreviewComponent],
  providers: [SignedOutPreviews],
  templateUrl: './signed-out-queue.component.html',
  styleUrl: './signed-out-queue.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SignedOutQueueComponent implements OnInit {
  /** The staged list may have changed: the page GETs it again. */
  readonly changed = output<void>();

  private readonly queue = inject(SignedOutQueueService);
  private readonly launcher = inject(StagedSubmissionLauncher);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly platformId = inject(PLATFORM_ID);

  protected readonly rows = signal<SignedOutSubmission[]>([]);
  protected readonly hasMore = signal(false);
  protected readonly hidden = signal(true);
  protected readonly isWorking = signal(false);
  protected readonly isLoading = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly rowError = signal<{ id: number; message: string } | null>(null);
  protected readonly ukDateTime = ukDateTime;

  private pagesLoaded = 0;
  /** Only the newest read may change the list: an older one still in flight is dropped. */
  private latestRead = 0;

  private readonly _tabBusy = (bindTabBusy(this.isWorking), true);

  ngOnInit(): void {
    if (isPlatformBrowser(this.platformId)) {
      void this.load();
    }
  }

  protected isWebLink(url: string): boolean {
    return /^https?:\/\//i.test(url);
  }

  /** Reads from the newest link, as many pages as are already loaded, and replaces the rows. */
  load(): Promise<void> {
    const wanted = Math.max(this.pagesLoaded, 1);
    return this.read(async () => {
      let rows: SignedOutSubmission[] = [];
      let pages = 0;
      let hasMore = false;
      do {
        const page = await firstValueFrom(this.queue.list(rows.at(-1)?.id));
        rows = [...rows, ...(page?.submissions ?? [])];
        hasMore = page?.hasMore ?? false;
        pages++;
      } while (pages < wanted && hasMore);
      return { rows, hasMore, pages };
    });
  }

  loadMore(): void {
    const loaded = this.rows();
    const last = loaded.at(-1);
    if (!last || this.isLoading() || this.isWorking()) {
      return;
    }
    const pages = this.pagesLoaded + 1;
    void this.read(async () => {
      const page = await firstValueFrom(this.queue.list(last.id));
      return { rows: [...loaded, ...(page?.submissions ?? [])], hasMore: page?.hasMore ?? false, pages };
    });
  }

  private async read(
    fetch: () => Promise<{ rows: SignedOutSubmission[]; hasMore: boolean; pages: number }>
  ): Promise<void> {
    const read = ++this.latestRead;
    this.isLoading.set(true);
    this.loadError.set(null);
    try {
      const { rows, hasMore, pages } = await fetch();
      if (read !== this.latestRead) {
        return;
      }
      this.pagesLoaded = pages;
      this.rows.set(rows);
      this.hasMore.set(hasMore);
      this.hidden.set(false);
    } catch (error) {
      if (read !== this.latestRead) {
        return;
      }
      console.error(error);
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      this.hidden.set(status === 404);
      if (status !== 404) {
        this.loadError.set(status === 503 ? UNAVAILABLE : 'The signed-out queue could not be loaded.');
      }
    } finally {
      if (read === this.latestRead) {
        this.isLoading.set(false);
      }
    }
  }

  /** Command, then GET both lists again. A newly staged item opens in the Add dialog. */
  async promote(row: SignedOutSubmission): Promise<void> {
    if (this.isWorking()) {
      return;
    }
    this.isWorking.set(true);
    this.rowError.set(null);
    let staged: string | undefined;
    try {
      const response = await firstValueFrom(this.queue.promote(row.id));
      const outcome = response.body?.outcome;
      if (outcome === 'Staged') {
        staged = response.body?.staged?.id;
      } else {
        this.say(outcomeMessage(outcome));
      }
      await this.refresh();
    } catch (error) {
      console.error(error);
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      if (status === 404) {
        this.say('Not promoted: the link has gone from the queue, or staging is off.');
        await this.refresh();
      } else {
        this.rowError.set({ id: row.id, message: refusalMessage(error, status) });
      }
    } finally {
      this.isWorking.set(false);
    }
    if (staged) {
      await this.launcher.open(staged);
      this.changed.emit();
    }
  }

  /** Any row can be dismissed (#848): confirm, command, then GET the queue again. */
  async dismiss(row: SignedOutSubmission): Promise<void> {
    if (this.isWorking()) {
      return;
    }
    const ref = this.dialog.open(ConfirmComponent, {
      data: { title: 'Dismiss link', question: `Dismiss “${row.url}”? It leaves the queue and is not added.` },
      disableClose: true,
      autoFocus: true
    });
    const confirmed = (await firstValueFrom(ref.afterClosed()))?.result === true;
    if (!confirmed || this.isWorking()) {
      return;
    }
    this.isWorking.set(true);
    this.rowError.set(null);
    try {
      await firstValueFrom(this.queue.dismiss(row.id));
      await this.load();
    } catch (error) {
      console.error(error);
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      if (status === 404) {
        this.say('The link had already gone from the queue.');
        await this.load();
      } else {
        this.rowError.set({ id: row.id, message: status === 503 ? UNAVAILABLE : 'Could not dismiss this link. Try again.' });
      }
    } finally {
      this.isWorking.set(false);
    }
  }

  private async refresh(): Promise<void> {
    this.changed.emit();
    await this.load();
  }

  private say(message: string): void {
    this.snackBar.open(message, 'Ok', { duration: 6000 });
  }
}

function outcomeMessage(outcome: SignedOutPromoteOutcome['outcome'] | undefined): string {
  switch (outcome) {
    case 'AlreadyStaged':
      return 'That link is already pending.';
    case 'AlreadyInCatalogue':
      return 'That link is already in the catalogue.';
    case 'AlreadyPromoted':
      return 'That link was already promoted.';
    default:
      return 'Done.';
  }
}

function refusalMessage(error: unknown, status: number): string {
  if (status === 503) {
    return UNAVAILABLE;
  }
  if (status === 409) {
    return 'Another request is working on this link. Try again.';
  }
  const message = (error as HttpErrorResponse).error?.message;
  if (typeof message === 'string' && message) {
    return message;
  }
  return status === 422 ? 'This link was rejected.' : 'Could not promote this link. Try again.';
}
