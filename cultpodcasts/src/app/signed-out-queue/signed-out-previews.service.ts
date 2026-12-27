import { inject, Injectable, Signal, signal, WritableSignal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SignedOutPromotePreview, SignedOutQueueService } from './signed-out-queue.service';

export type SignedOutPreviewState =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'done'; preview: SignedOutPromotePreview };

/**
 * One look-up per link while the queue is on the page: each costs platform lookups and a page scrape (Api#520), so a
 * re-read of the queue, a rebuilt row or a newer copy of the same link reuses the answer. Provided by the queue.
 */
@Injectable()
export class SignedOutPreviews {
  private readonly queue = inject(SignedOutQueueService);
  private readonly byUrl = new Map<string, WritableSignal<SignedOutPreviewState>>();

  get(id: number, url: string): Signal<SignedOutPreviewState> {
    let entry = this.byUrl.get(url);
    if (!entry) {
      entry = signal<SignedOutPreviewState>({ state: 'loading' });
      this.byUrl.set(url, entry);
      void this.look(id, entry);
    }
    return entry;
  }

  /** The curator asked again after a failure. */
  retry(id: number, url: string): void {
    const entry = this.byUrl.get(url);
    if (entry && entry().state === 'failed') {
      entry.set({ state: 'loading' });
      void this.look(id, entry);
    }
  }

  private async look(id: number, entry: WritableSignal<SignedOutPreviewState>): Promise<void> {
    try {
      const preview = await firstValueFrom(this.queue.preview(id));
      entry.set({ state: 'done', preview });
    } catch (error) {
      console.warn('A signed-out link could not be looked at.', error);
      entry.set({ state: 'failed' });
    }
  }
}
