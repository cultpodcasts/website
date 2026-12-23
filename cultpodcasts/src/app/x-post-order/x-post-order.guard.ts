import { CanDeactivateFn } from '@angular/router';

/** A page that can hold unsaved edits and asks before the curator leaves it. */
export interface HasUnsavedChanges {
  canLeave(): boolean | Promise<boolean>;
}

export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = component => component.canLeave();
