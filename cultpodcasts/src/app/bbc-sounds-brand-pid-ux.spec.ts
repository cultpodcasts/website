import { FormControl } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  BBC_SOUNDS_BRAND_PID_CONFIRM_QUESTION,
  BBC_SOUNDS_BRAND_PID_CONFIRM_TITLE,
  BBC_SOUNDS_BRAND_PID_RESOLVE_FAILURE,
  confirmBbcSoundsBrandPidIfNeeded,
  isSettingBbcSoundsBrandPid,
  normalizeBbcSoundsBrandPidInput,
  prepareBbcSoundsBrandPidChangesForSave,
  resolveBbcSoundsBrandPidFromField
} from './bbc-sounds-brand-pid-ux';
import { ConfirmComponent } from './confirm/confirm.component';
import { EditPodcastPost } from './edit-podcast-post.interface';

describe('bbc-sounds-brand-pid-ux (#734)', () => {
  it('isSettingBbcSoundsBrandPid is true only for a non-empty PID change', () => {
    expect(isSettingBbcSoundsBrandPid({ bbcSoundsBrandPid: 'm000psj8' })).toBe(true);
    expect(isSettingBbcSoundsBrandPid({ bbcSoundsBrandPid: '  ' })).toBe(false);
    expect(isSettingBbcSoundsBrandPid({ bbcSoundsBrandPid: '' })).toBe(false);
    expect(isSettingBbcSoundsBrandPid({ spotifyId: 'x' })).toBe(false);
  });

  it('normalizeBbcSoundsBrandPidInput resolves URLs when lookup is allowed', () => {
    expect(
      normalizeBbcSoundsBrandPidInput('https://www.bbc.co.uk/sounds/brand/m000psj8', true)
    ).toBe('m000psj8');
    expect(normalizeBbcSoundsBrandPidInput('  M000psj8  ', true)).toBe('m000psj8');
  });

  it('normalizeBbcSoundsBrandPidInput accepts only a bare PID when lookup is forbidden', () => {
    expect(normalizeBbcSoundsBrandPidInput('  M000psj8  ', false)).toBe('m000psj8');
    expect(
      normalizeBbcSoundsBrandPidInput('https://www.bbc.co.uk/sounds/brand/m000psj8', false)
    ).toBeNull();
    expect(normalizeBbcSoundsBrandPidInput('not a pid', false)).toBeNull();
  });

  it('resolveBbcSoundsBrandPidFromField fills the control when evidence allows lookup', () => {
    const snackOpen = vi.fn();
    const snackBar = { open: snackOpen } as unknown as MatSnackBar;
    const control = new FormControl('https://www.bbc.co.uk/sounds/brand/m000psj8', {
      nonNullable: true
    });

    resolveBbcSoundsBrandPidFromField(control, snackBar, true);

    expect(control.value).toBe('m000psj8');
    expect(snackOpen).not.toHaveBeenCalled();
  });

  it('resolveBbcSoundsBrandPidFromField snacks and leaves the value when unresolved', () => {
    const snackOpen = vi.fn();
    const snackBar = { open: snackOpen } as unknown as MatSnackBar;
    const control = new FormControl('https://open.spotify.com/show/abc', { nonNullable: true });

    resolveBbcSoundsBrandPidFromField(control, snackBar, true);

    expect(control.value).toBe('https://open.spotify.com/show/abc');
    expect(snackOpen).toHaveBeenCalledWith(BBC_SOUNDS_BRAND_PID_RESOLVE_FAILURE, 'Ok', {
      duration: 8000
    });
  });

  it('resolveBbcSoundsBrandPidFromField is a no-op without Sounds evidence', () => {
    const snackOpen = vi.fn();
    const snackBar = { open: snackOpen } as unknown as MatSnackBar;
    const control = new FormControl('https://www.bbc.co.uk/sounds/brand/m000psj8', {
      nonNullable: true
    });

    resolveBbcSoundsBrandPidFromField(control, snackBar, false);

    expect(control.value).toBe('https://www.bbc.co.uk/sounds/brand/m000psj8');
    expect(snackOpen).not.toHaveBeenCalled();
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

  it('prepareBbcSoundsBrandPidChangesForSave resolves a forgotten URL when evidence is on', async () => {
    const snackOpen = vi.fn();
    const snackBar = { open: snackOpen } as unknown as MatSnackBar;
    const dialog = { open: vi.fn() } as unknown as MatDialog;
    const control = new FormControl('https://www.bbc.co.uk/sounds/brand/m000psj8', {
      nonNullable: true
    });
    const changes: EditPodcastPost = {
      bbcSoundsBrandPid: 'https://www.bbc.co.uk/sounds/brand/m000psj8'
    };

    await expect(
      prepareBbcSoundsBrandPidChangesForSave(dialog, snackBar, control, changes, true)
    ).resolves.toBe(true);

    expect(changes.bbcSoundsBrandPid).toBe('m000psj8');
    expect(control.value).toBe('m000psj8');
    expect(snackOpen).not.toHaveBeenCalled();
  });

  it('prepareBbcSoundsBrandPidChangesForSave rejects a URL paste without Sounds evidence', async () => {
    const snackOpen = vi.fn();
    const snackBar = { open: snackOpen } as unknown as MatSnackBar;
    const open = vi.fn();
    const dialog = { open } as unknown as MatDialog;
    const control = new FormControl('https://www.bbc.co.uk/sounds/brand/m000psj8', {
      nonNullable: true
    });
    const changes: EditPodcastPost = {
      bbcSoundsBrandPid: 'https://www.bbc.co.uk/sounds/brand/m000psj8'
    };

    await expect(
      prepareBbcSoundsBrandPidChangesForSave(dialog, snackBar, control, changes, false)
    ).resolves.toBe(false);

    expect(changes.bbcSoundsBrandPid).toBe('https://www.bbc.co.uk/sounds/brand/m000psj8');
    expect(control.value).toBe('https://www.bbc.co.uk/sounds/brand/m000psj8');
    expect(snackOpen).toHaveBeenCalledWith(BBC_SOUNDS_BRAND_PID_RESOLVE_FAILURE, 'Ok', {
      duration: 8000
    });
    expect(open).not.toHaveBeenCalled();
  });

  it('prepareBbcSoundsBrandPidChangesForSave lowercases a bare PID without evidence then confirms', async () => {
    const snackOpen = vi.fn();
    const snackBar = { open: snackOpen } as unknown as MatSnackBar;
    const open = vi.fn(() => ({ afterClosed: () => of({ result: true }) }));
    const dialog = { open } as unknown as MatDialog;
    const control = new FormControl('M000psj8', { nonNullable: true });
    const changes: EditPodcastPost = { bbcSoundsBrandPid: 'M000psj8' };

    await expect(
      prepareBbcSoundsBrandPidChangesForSave(dialog, snackBar, control, changes, false)
    ).resolves.toBe(true);

    expect(changes.bbcSoundsBrandPid).toBe('m000psj8');
    expect(control.value).toBe('m000psj8');
    expect(open).toHaveBeenCalledWith(ConfirmComponent, {
      data: {
        title: BBC_SOUNDS_BRAND_PID_CONFIRM_TITLE,
        question: BBC_SOUNDS_BRAND_PID_CONFIRM_QUESTION
      }
    });
  });
});
