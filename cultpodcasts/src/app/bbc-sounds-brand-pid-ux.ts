import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { ConfirmComponent } from './confirm/confirm.component';
import { EditPodcastPost } from './edit-podcast-post.interface';
import { resolveBbcSoundsBrandPid } from './resolve-bbc-sounds-brand-pid';

export const BBC_SOUNDS_BRAND_PID_CONFIRM_TITLE = 'BBC Sounds brand PID';
export const BBC_SOUNDS_BRAND_PID_CONFIRM_QUESTION = 'Are you sure this is a BBC podcast?';

/** True when the PATCH body sets a non-empty brand PID. */
export function isSettingBbcSoundsBrandPid(changes: EditPodcastPost): boolean {
  const pid = changes.bbcSoundsBrandPid;
  return typeof pid === 'string' && pid.trim().length > 0;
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

/** Resolve the control value into a PID when evidence allows lookup; null if unresolved. */
export function applyBbcSoundsBrandPidLookup(input: string): string | null {
  return resolveBbcSoundsBrandPid(input);
}
