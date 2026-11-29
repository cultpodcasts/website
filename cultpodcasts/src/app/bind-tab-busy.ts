import { DestroyRef, Signal, effect, inject } from '@angular/core';
import { TabBusyIndicatorService } from './tab-busy-indicator.service';

/**
 * Keep the shared tab favicon busy cue in sync with an indeterminate busy signal.
 * Call from a field initializer or constructor (injection context).
 *
 * Starts one {@link TabBusyIndicatorService} hold when `busy` becomes true; releases it when
 * false. On destroy, releases a hold still held by this binding so tear-down clears the cue.
 *
 * Specs that `new` a component without TestBed have no injection context — this is a no-op
 * there (those tests do not cover the favicon cue).
 */
export function bindTabBusy(busy: Signal<boolean>): void {
  let tabBusy: TabBusyIndicatorService;
  let destroyRef: DestroyRef;
  try {
    tabBusy = inject(TabBusyIndicatorService);
    destroyRef = inject(DestroyRef);
  } catch {
    return;
  }
  let holding = false;

  const effectRef = effect(() => {
    const on = busy();
    if (on && !holding) {
      tabBusy.start();
      holding = true;
    } else if (!on && holding) {
      tabBusy.stop();
      holding = false;
    }
  });

  destroyRef.onDestroy(() => {
    effectRef.destroy();
    if (holding) {
      tabBusy.stop();
      holding = false;
    }
  });
}
