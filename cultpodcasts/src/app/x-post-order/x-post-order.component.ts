import { HttpErrorResponse } from '@angular/common/http';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, HostListener, OnInit, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { bindTabBusy } from '../bind-tab-busy';
import { ConfirmComponent } from '../confirm/confirm.component';
import { ukDateTime } from '../pending-submissions.util';
import type { HasUnsavedChanges } from './x-post-order.guard';
import { XPostOrderService } from './x-post-order.service';
import type { XPostQueueItemDto } from '@cultpodcasts/contracts';
import {
  X_POST_ORDER_LIMIT,
  moveBounds,
  moveEntry,
  postingOrder,
  rearranged,
  rejectedIdFromMessage,
  sameOrder,
  xPostOrderErrorMessage
} from './x-post-order.util';

/**
 * Admin page (`/x-post-order`, website #815 / #827, RPP #2009): the eligible X posting queue, in the order posting
 * will follow. With nothing saved that is the default order; reordering and saving stores the whole list; Clear order
 * returns to the default. Admin only. Commands answer an empty 202, then the page GETs and binds both bodies (CQRS).
 * The budget forecast from the queue describes the default order only, so it is shown for nothing else.
 */
@Component({
  selector: 'app-x-post-order',
  imports: [DragDropModule, MatButtonModule, MatIconModule, MatProgressBarModule],
  templateUrl: './x-post-order.component.html',
  styleUrl: './x-post-order.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { ngSkipHydration: 'true' }
})
export class XPostOrderComponent implements OnInit, HasUnsavedChanges {
  private readonly service = inject(XPostOrderService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly platformId = inject(PLATFORM_ID);

  protected readonly isLoading = signal(true);
  protected readonly isWorking = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saveError = signal<string | null>(null);
  /** Id (lower-case) the server named in its last 400, flagged in the list. */
  protected readonly rejectedId = signal<string | null>(null);
  /** The queue as last read, arranged in the stored posting order. */
  protected readonly saved = signal<XPostQueueItemDto[]>([]);
  protected readonly items = signal<XPostQueueItemDto[]>([]);
  /** The eligible queue in its own (default) order, as last read. */
  private queue: readonly XPostQueueItemDto[] = [];
  /** Ids of the stored order; empty when nothing is saved. */
  private readonly storedIds = signal<string[]>([]);
  protected readonly updatedUtc = signal<string | null>(null);
  protected readonly limit = X_POST_ORDER_LIMIT;
  protected readonly ukDateTime = ukDateTime;

  private readonly _tabBusy = (bindTabBusy(this.isWorking), true);

  protected readonly dirty = computed(() => !sameOrder(this.saved(), this.items()));
  protected readonly hasStoredOrder = computed(() => this.storedIds().length > 0);
  protected readonly isDefaultOrder = computed(() => !this.hasStoredOrder() && !this.dirty());
  /** Stored ids no longer in the queue: posting skips them, and the next save leaves them out. */
  protected readonly staleCount = computed(() => {
    const listed = new Set(this.saved().map(i => i.id.toLowerCase()));
    return this.storedIds().filter(id => !listed.has(id.toLowerCase())).length;
  });
  protected readonly busyReason = computed(() =>
    this.isLoading() ? 'Loading the queue…' : this.isWorking() ? 'Saving…' : null);
  protected readonly saveBlocked = computed(() =>
    this.busyReason() ?? (this.loadError() ? 'The queue did not load: use Try again first.'
      : !this.dirty() ? 'No changes to save.' : null));

  ngOnInit(): void {
    if (isPlatformBrowser(this.platformId)) {
      void this.load();
    }
  }

  @HostListener('window:beforeunload', ['$event'])
  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.dirty()) {
      event.preventDefault();
    }
  }

  /** Route guard hook: ask before discarding unsaved edits. */
  async canLeave(): Promise<boolean> {
    return !this.dirty() || this.confirm('Unsaved changes', 'Leave this page and lose the changes to the X posting order that are not saved?');
  }

  /** GET the queue and the stored order and bind those bodies. */
  async load(): Promise<void> {
    this.isLoading.set(true);
    this.loadError.set(null);
    try {
      await this.bind();
    } catch (error) {
      console.error(error);
      this.loadError.set(xPostOrderErrorMessage(this.statusOf(error), 'load'));
    } finally {
      this.isLoading.set(false);
    }
  }

  protected move(index: number, to: number): void {
    if (this.busyReason()) {
      return;
    }
    const { first, last } = moveBounds(this.items(), index);
    const target = Math.max(first, Math.min(last, to));
    if (target === index) {
      return;
    }
    // A saved order cannot hold a place below the limit, so the move would be lost on reload.
    if (target >= X_POST_ORDER_LIMIT) {
      this.snackBar.open(`Only the first ${X_POST_ORDER_LIMIT} items can be arranged.`, 'Ok', { duration: 8000 });
      return;
    }
    this.items.set(rearranged(this.queue, moveEntry(this.items(), index, target), X_POST_ORDER_LIMIT));
  }

  /** Where the up or down button puts an item. Up from below the limit goes straight into the saved order. */
  protected stepTarget(index: number, step: -1 | 1): number {
    return step < 0 && index >= X_POST_ORDER_LIMIT ? X_POST_ORDER_LIMIT - 1 : index + step;
  }

  protected canMove(index: number, step: -1 | 1): boolean {
    const { first, last } = moveBounds(this.items(), index);
    const target = this.stepTarget(index, step);
    return !this.busyReason() && target >= first && target <= Math.min(last, X_POST_ORDER_LIMIT - 1);
  }

  protected drop(event: CdkDragDrop<XPostQueueItemDto[]>): void {
    this.move(event.previousIndex, event.currentIndex);
  }

  /** Drops the entry the server rejected: an explicit curator action, never silent. */
  protected dropRejected(): void {
    const id = this.rejectedId();
    if (!id) {
      return;
    }
    this.items.set(this.items().filter(e => e.id.toLowerCase() !== id));
    this.rejectedId.set(null);
    this.saveError.set(null);
  }

  /** PUT an empty list (after confirming), then GET: posting goes back to the default order. */
  protected async clear(): Promise<void> {
    if (this.busyReason() || !this.hasStoredOrder()) {
      return;
    }
    if (await this.confirm('Clear the order', 'Remove the saved order? Posting goes back to the default order straight away.')) {
      await this.write([], 'X posting order cleared.');
    }
  }

  protected async discard(): Promise<void> {
    if (this.busyReason() || !this.dirty()) {
      return;
    }
    if (await this.confirm('Discard changes', 'Throw away your unsaved changes?')) {
      this.items.set([...this.saved()]);
      this.saveError.set(null);
      this.rejectedId.set(null);
    }
  }

  /** PUT the listed order, then GET and bind. A 400 keeps the draft and names the rejected entry. */
  async save(): Promise<void> {
    if (this.saveBlocked()) {
      return;
    }
    await this.write(this.items().slice(0, X_POST_ORDER_LIMIT), 'X posting order saved.');
  }

  private async write(items: XPostQueueItemDto[], done: string): Promise<void> {
    this.isWorking.set(true);
    this.saveError.set(null);
    this.rejectedId.set(null);
    try {
      await firstValueFrom(this.service.put(items));
    } catch (error) {
      console.error(error);
      const status = this.statusOf(error);
      const server = this.serverMessage(error);
      const message = xPostOrderErrorMessage(status, 'save', server);
      this.saveError.set(message);
      if (status === 400) {
        this.rejectedId.set(rejectedIdFromMessage(server));
      }
      this.snackBar.open(message, 'Ok', { duration: 8000 });
      this.isWorking.set(false);
      return;
    }
    try {
      await this.bind();
      this.snackBar.open(done, 'Ok', { duration: 5000 });
    } catch (error) {
      console.error(error);
      // The write was accepted, so a failing GET does not leave the page dirty.
      this.storedIds.set(items.map(i => i.id));
      this.saved.set([...this.items()]);
      this.loadError.set(`${done.replace(/\.$/, '')}, but the queue could not be reloaded.`);
    } finally {
      this.isWorking.set(false);
    }
  }

  protected isRejected(entry: XPostQueueItemDto): boolean {
    return this.rejectedId() === entry.id.toLowerCase();
  }

  private async bind(): Promise<void> {
    const [queue, order] = await Promise.all([
      firstValueFrom(this.service.getQueue()),
      firstValueFrom(this.service.get())
    ]);
    const storedIds = [...(order.items ?? [])].sort((a, b) => a.rank - b.rank).map(i => i.id);
    const listed = postingOrder(queue.items ?? [], storedIds);
    this.queue = queue.items ?? [];
    this.storedIds.set(storedIds);
    this.saved.set(listed);
    this.items.set([...listed]);
    this.updatedUtc.set(order.updatedUtc ?? null);
  }

  private async confirm(title: string, question: string): Promise<boolean> {
    const ref = this.dialog.open(ConfirmComponent, { data: { title, question }, disableClose: true, autoFocus: true });
    return (await firstValueFrom(ref.afterClosed()))?.result === true;
  }

  private statusOf(error: unknown): number {
    return error instanceof HttpErrorResponse ? error.status : 0;
  }

  private serverMessage(error: unknown): string | null {
    const body = error instanceof HttpErrorResponse ? error.error : null;
    return typeof body?.error === 'string' ? body.error : null;
  }
}
