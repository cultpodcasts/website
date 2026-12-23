import { ChangeDetectorRef } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { UntweetFallbackDialogComponent } from '../untweet-fallback-dialog/untweet-fallback-dialog.component';
import { EditEpisodeDialogComponent } from './edit-episode-dialog.component';

const podcastId = '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const episodeId = '7e6d5c4b-3a29-4180-9f8e-7d6c5b4a3921';

describe('EditEpisodeDialogComponent un-tweet fallback (RPP#1936)', () => {
  let component: EditEpisodeDialogComponent;
  let dialogRef: { close: ReturnType<typeof vi.fn> };
  let open: ReturnType<typeof vi.fn>;

  const failedResponse = {
    tweetDeleted: false, tweetDeleteFailure: 'TooManyRequests', tweetPostId: '1850000000000000001',
    blueskyPostDeleted: null, searchIndexerState: 'Executed'
  };

  beforeEach(() => {
    dialogRef = { close: vi.fn() };
    open = vi.fn();
    component = new EditEpisodeDialogComponent(
      {} as AuthServiceWrapper,
      {} as HttpClient,
      dialogRef as unknown as MatDialogRef<EditEpisodeDialogComponent, any>,
      { podcastIdentifier: 'Synthetic Podcast', episodeId },
      { open } as unknown as MatDialog,
      {} as ChangeDetectorRef,
      { navigate: vi.fn() } as unknown as Router,
      { open: vi.fn() } as unknown as MatSnackBar);
  });

  function sendThenSave(response: unknown) {
    open.mockReturnValueOnce({ componentInstance: { submit: vi.fn() }, afterClosed: () => of({ updated: true, response }) });
  }

  const flush = async () => { for (let i = 0; i < 10; i++) { await Promise.resolve(); } };

  it('opens the Delete manually dialog before closing when the save could not delete the tweet', async () => {
    sendThenSave(failedResponse);
    open.mockReturnValueOnce({ afterClosed: () => of({ markedUnTweeted: true, episode: { id: episodeId } }) });

    component.send(podcastId, episodeId, { tweeted: false });
    await flush();

    expect(open).toHaveBeenCalledTimes(2);
    expect(open.mock.calls[1][0]).toBe(UntweetFallbackDialogComponent);
    expect(open.mock.calls[1][1].data).toEqual({
      episodeId, tweetDeleteFailure: 'TooManyRequests', tweetPostId: '1850000000000000001'
    });
    // Resolved by the curator: no stale "could not delete" snack for the caller.
    expect(dialogRef.close).toHaveBeenCalledWith({
      updated: true,
      response: { tweetDeleted: null, blueskyPostDeleted: null, searchIndexerState: 'Executed' },
      podcastId
    });
  });

  it('keeps the failure in the response when the curator closes the fallback without marking', async () => {
    sendThenSave(failedResponse);
    open.mockReturnValueOnce({ afterClosed: () => of({ closed: true }) });

    component.send(podcastId, episodeId, { tweeted: false });
    await flush();

    expect(dialogRef.close).toHaveBeenCalledWith({ updated: true, response: failedResponse, podcastId });
  });

  it('still closes the edit dialog with the original response when the fallback dialog cannot open', async () => {
    sendThenSave(failedResponse);
    open.mockImplementationOnce(() => { throw new Error('dialog failed'); });

    component.send(podcastId, episodeId, { tweeted: false });
    await flush();

    expect(dialogRef.close).toHaveBeenCalledWith({ updated: true, response: failedResponse, podcastId });
  });

  it('does not open the fallback when the delete succeeded', async () => {
    const ok = { tweetDeleted: true, blueskyPostDeleted: null, searchIndexerState: 'Executed' };
    sendThenSave(ok);

    component.send(podcastId, episodeId, { tweeted: false });
    await flush();

    expect(open).toHaveBeenCalledTimes(1);
    expect(dialogRef.close).toHaveBeenCalledWith({ updated: true, response: ok, podcastId });
  });
});
