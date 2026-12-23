import { HttpErrorResponse } from '@angular/common/http';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, HostListener, OnInit, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import type { ContentKindDto } from '@cultpodcasts/contracts';
import { firstValueFrom } from 'rxjs';
import { bindTabBusy } from '../bind-tab-busy';
import { ConfirmComponent } from '../confirm/confirm.component';
import type { HasUnsavedChanges } from './x-post-order.guard';
import { XPostOrderEntry, XPostOrderService } from './x-post-order.service';
import {
  X_POST_KINDS,
  X_POST_ORDER_LIMIT,
  moveEntry,
  rejectedIdFromMessage,
  sameOrder,
  xPostOrderAddBlocked,
  xPostOrderErrorMessage
} from './x-post-order.util';

/**
 * Admin page (`/x-post-order`, website #815, RPP #1990 / #1947 S4): the curator's order for the daily X posting
 * budget. Admin only. Save PUTs the whole list (empty 202), then the page GETs and binds that body (CQRS).
 *
 * The server's GET can hold stale entries (tweeted or aged out) while its PUT rejects any ineligible id with a 400
 * that names the first offender. The page never drops entries silently: it shows the server message, flags the
 * named row and offers "Drop this entry". There is no read route for the eligible queue yet, so entries are the ids
 * from GET plus ids the curator adds by hand.
 */
@Component({
  selector: 'app-x-post-order',
  imports: [DragDropModule, FormsModule, MatButtonModule, MatFormFieldModule, MatIconModule, MatInputModule,
    MatProgressBarModule, MatSelectModule],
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
  protected readonly saved = signal<XPostOrderEntry[]>([]);
  protected readonly items = signal<XPostOrderEntry[]>([]);
  protected readonly updatedUtc = signal<string | null>(null);
  protected readonly newId = signal('');
  protected readonly newKind = signal<ContentKindDto>('Episode');
  protected readonly kinds = X_POST_KINDS;
  protected readonly limit = X_POST_ORDER_LIMIT;

  private readonly _tabBusy = (bindTabBusy(this.isWorking), true);

  protected readonly dirty = computed(() => !sameOrder(this.saved(), this.items()));
  protected readonly busyReason = computed(() =>
    this.isLoading() ? 'Loading the order…' : this.isWorking() ? 'Saving…' : null);
  protected readonly addBlocked = computed(() =>
    this.busyReason() ?? (this.loadError() ? 'The order did not load: use Try again first.'
      : xPostOrderAddBlocked(this.newId(), this.newKind(), this.items())));
  protected readonly saveBlocked = computed(() =>
    this.busyReason() ?? (this.loadError() ? 'The order did not load: use Try again first.'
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

  /** GET the order and bind that body. */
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
    this.items.set(moveEntry(this.items(), index, to));
  }

  protected drop(event: CdkDragDrop<XPostOrderEntry[]>): void {
    this.move(event.previousIndex, event.currentIndex);
  }

  protected removeAt(index: number): void {
    if (this.busyReason()) {
      return;
    }
    this.items.set(this.items().filter((_, i) => i !== index));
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

  protected async clear(): Promise<void> {
    if (this.busyReason() || this.items().length === 0) {
      return;
    }
    if (await this.confirm('Clear the order', 'Remove every item from the order? It takes effect when you save; an empty order means the posting run uses its default ranking.')) {
      this.items.set([]);
      this.rejectedId.set(null);
    }
  }

  protected async discard(): Promise<void> {
    if (this.busyReason() || !this.dirty()) {
      return;
    }
    if (await this.confirm('Discard changes', 'Throw away your unsaved changes and go back to the stored order?')) {
      this.items.set([...this.saved()]);
      this.saveError.set(null);
      this.rejectedId.set(null);
    }
  }

  protected add(): void {
    if (this.addBlocked()) {
      return;
    }
    this.items.set([...this.items(), { id: this.newId().trim().toLowerCase(), kind: this.newKind() }]);
    this.newId.set('');
  }

  /** PUT the order, then GET and bind. A 400 keeps the draft and names the rejected entry. */
  async save(): Promise<void> {
    if (this.saveBlocked()) {
      return;
    }
    this.isWorking.set(true);
    this.saveError.set(null);
    this.rejectedId.set(null);
    try {
      await firstValueFrom(this.service.put(this.items()));
      await this.bind();
      this.snackBar.open('X posting order saved.', 'Ok', { duration: 5000 });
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
    } finally {
      this.isWorking.set(false);
    }
  }

  protected isRejected(entry: XPostOrderEntry): boolean {
    return this.rejectedId() === entry.id.toLowerCase();
  }

  private async bind(): Promise<void> {
    const response = await firstValueFrom(this.service.get());
    const entries = [...(response.items ?? [])]
      .sort((a, b) => a.rank - b.rank)
      .map(i => ({ id: i.id, kind: i.kind }));
    this.saved.set(entries);
    this.items.set([...entries]);
    this.updatedUtc.set(response.updatedUtc ?? null);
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
