import { FormControl } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { ConfirmComponent } from './confirm/confirm.component';
import { EditPodcastPost } from './edit-podcast-post.interface';
import {
  parseBareBbcSoundsBrandPid,
  resolveBbcSoundsBrandPid
} from './resolve-bbc-sounds-brand-pid';

export const BBC_SOUNDS_BRAND_PID_CONFIRM_TITLE = 'BBC Sounds brand PID';
export const BBC_SOUNDS_BRAND_PID_CONFIRM_QUESTION = 'Are you sure this is a BBC podcast?';
export const BBC_SOUNDS_BRAND_PID_RESOLVE_FAILURE =
  'Could not resolve a BBC Sounds brand PID from that value.';

/** True when the PATCH body sets a non-empty brand PID. */
export function isSettingBbcSoundsBrandPid(changes: EditPodcastPost): boolean {
  const pid = changes.bbcSoundsBrandPid;
  return typeof pid === 'string' && pid.trim().length > 0;
}

/**
 * Field → PID or null for save / Resolve.
 * With Sounds evidence: URL→PID resolve. Without: bare PID only (no URL extraction).
 */
export function normalizeBbcSoundsBrandPidInput(
  input: string,
  allowUrlLookup: boolean
): string | null {
  if (allowUrlLookup) {
    return resolveBbcSoundsBrandPid(input);
  }
  return parseBareBbcSoundsBrandPid(input);
}

/**
 * Resolve button: when evidence allows lookup, resolve the control into a bare PID.
 * Shows the shared failure snackbar and leaves the value unchanged on null.
 */
export function resolveBbcSoundsBrandPidFromField(
  control: FormControl<string> | undefined,
  snackBar: MatSnackBar,
  hasBbcSoundsEpisode: boolean
): void {
  if (!hasBbcSoundsEpisode || !control) {
    return;
  }
  const resolved = resolveBbcSoundsBrandPid(control.value);
  if (resolved == null) {
    snackBar.open(BBC_SOUNDS_BRAND_PID_RESOLVE_FAILURE, 'Ok', { duration: 8000 });
    return;
  }
  control.setValue(resolved);
}

/**
 * When the curator sets a brand PID without Sounds evidence, ask for confirm.
 * Returns true when save may proceed (evidence present, no PID set, or Yes).
 * Cancel / No leaves the form unchanged and returns false.
 */
export async function confirmBbcSoundsBrandPidIfNeeded(
  dialog: MatDialog,
  changes: EditPodcastPost,
  hasBbcSoundsEpisode: boolean
): Promise<boolean> {
  if (hasBbcSoundsEpisode || !isSettingBbcSoundsBrandPid(changes)) {
    return true;
  }
  const closed = await firstValueFrom(
    dialog
      .open(ConfirmComponent, {
        data: {
          title: BBC_SOUNDS_BRAND_PID_CONFIRM_TITLE,
          question: BBC_SOUNDS_BRAND_PID_CONFIRM_QUESTION
        }
      })
      .afterClosed()
  );
  return (closed as { result?: boolean } | undefined)?.result === true;
}

/**
 * Save path: normalize/validate bbcSoundsBrandPid on the change set (and control),
 * then run the no-evidence confirm. Never PATCHes a raw URL / non-PID paste.
 * Returns false when validation fails or the curator cancels confirm.
 */
export async function prepareBbcSoundsBrandPidChangesForSave(
  dialog: MatDialog,
  snackBar: MatSnackBar,
  control: FormControl<string> | undefined,
  changes: EditPodcastPost,
  hasBbcSoundsEpisode: boolean
): Promise<boolean> {
  if (!isSettingBbcSoundsBrandPid(changes)) {
    return true;
  }

  const raw = changes.bbcSoundsBrandPid!;
  const normalized = normalizeBbcSoundsBrandPidInput(raw, hasBbcSoundsEpisode);
  if (normalized == null) {
    snackBar.open(BBC_SOUNDS_BRAND_PID_RESOLVE_FAILURE, 'Ok', { duration: 8000 });
    return false;
  }

  changes.bbcSoundsBrandPid = normalized;
  control?.setValue(normalized);

  return confirmBbcSoundsBrandPidIfNeeded(dialog, changes, hasBbcSoundsEpisode);
}
