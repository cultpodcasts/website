import { inject } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NavigationError } from '@angular/router';
import { ChunkLoadRecoveryService, isChunkLoadError } from './chunk-load-recovery.service';

/** A lazy route whose part of the app did not arrive: reload onto that route once, otherwise offer Reload. */
export function recoverFromNavigationError(event: NavigationError): void {
  if (!isChunkLoadError(event.error)) {
    return;
  }
  const recovery = inject(ChunkLoadRecoveryService);
  const snackBar = inject(MatSnackBar);
  const offerReload = () =>
    snackBar.open('That page failed to load.', 'Reload').onAction().subscribe(() => void recovery.reload(event.url, event.error));
  if (!recovery.tryAutoReload(event.url, event.error, offerReload)) {
    offerReload();
  }
}
