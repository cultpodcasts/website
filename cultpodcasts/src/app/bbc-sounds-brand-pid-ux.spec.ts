import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  BBC_SOUNDS_BRAND_PID_CONFIRM_QUESTION,
  BBC_SOUNDS_BRAND_PID_CONFIRM_TITLE,
  confirmBbcSoundsBrandPidIfNeeded,
  isSettingBbcSoundsBrandPid
} from './bbc-sounds-brand-pid-ux';
import { ConfirmComponent } from './confirm/confirm.component';

describe('bbc-sounds-brand-pid-ux (#734)', () => {
  it('isSettingBbcSoundsBrandPid is true only for a non-empty PID change', () => {
    expect(isSettingBbcSoundsBrandPid({ bbcSoundsBrandPid: 'm000psj8' })).toBe(true);
    expect(isSettingBbcSoundsBrandPid({ bbcSoundsBrandPid: '  ' })).toBe(false);
    expect(isSettingBbcSoundsBrandPid({ bbcSoundsBrandPid: '' })).toBe(false);
    expect(isSettingBbcSoundsBrandPid({ spotifyId: 'x' })).toBe(false);
  });

  it('skips confirm when the podcast already has Sounds evidence', async () => {
    const open = vi.fn();
    const dialog = { open } as unknown as MatDialog;

    await expect(
      confirmBbcSoundsBrandPidIfNeeded(dialog, { bbcSoundsBrandPid: 'm000psj8' }, true)
    ).resolves.toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it('skips confirm when clearing the PID or when PID is not in the change set', async () => {
    const open = vi.fn();
    const dialog = { open } as unknown as MatDialog;

    await expect(
      confirmBbcSoundsBrandPidIfNeeded(dialog, { bbcSoundsBrandPid: '' }, false)
    ).resolves.toBe(true);
    await expect(
      confirmBbcSoundsBrandPidIfNeeded(dialog, { spotifyId: 'show' }, false)
    ).resolves.toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it('opens ConfirmComponent when setting a PID without evidence and Yes continues', async () => {
    const open = vi.fn(() => ({ afterClosed: () => of({ result: true }) }));
    const dialog = { open } as unknown as MatDialog;

    await expect(
      confirmBbcSoundsBrandPidIfNeeded(dialog, { bbcSoundsBrandPid: 'm000psj8' }, false)
    ).resolves.toBe(true);
    expect(open).toHaveBeenCalledWith(ConfirmComponent, {
      data: {
        title: BBC_SOUNDS_BRAND_PID_CONFIRM_TITLE,
        question: BBC_SOUNDS_BRAND_PID_CONFIRM_QUESTION
      }
    });
  });

  it('returns false when the curator cancels the BBC podcast confirm', async () => {
    const open = vi.fn(() => ({ afterClosed: () => of({ result: false }) }));
    const dialog = { open } as unknown as MatDialog;

    await expect(
      confirmBbcSoundsBrandPidIfNeeded(dialog, { bbcSoundsBrandPid: 'm000psj8' }, false)
    ).resolves.toBe(false);
  });
});
