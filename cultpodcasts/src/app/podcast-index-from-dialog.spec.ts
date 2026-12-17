import { Subject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { IndexBacklogConfirmDialogComponent } from './index-backlog-confirm-dialog/index-backlog-confirm-dialog.component';
import { IndexDialogComponent } from './index-dialog/index-dialog.component';
import {
  confirmAndIndexPodcastBacklog,
  notifyPodcastIndexDialogResult,
  openPodcastIndexDialog,
  podcastIndexedSnackbarMessage
} from './podcast-index-from-dialog';

describe('podcast-index-from-dialog', () => {
  it('openPodcastIndexDialog opens IndexDialog with podcast kind and name', () => {
    const open = vi.fn();
    openPodcastIndexDialog({ open } as never, 'Clothesline Desk');
    expect(open).toHaveBeenCalledWith(
      IndexDialogComponent,
      expect.objectContaining({
        disableClose: true,
        data: { kind: 'podcast', name: 'Clothesline Desk' }
      })
    );
  });

  it('openPodcastIndexDialog with backlog: true passes backlog on IndexDialogData', () => {
    const open = vi.fn();
    openPodcastIndexDialog({ open } as never, 'Clothesline Desk', { backlog: true });
    expect(open).toHaveBeenCalledWith(
      IndexDialogComponent,
      expect.objectContaining({
        data: { kind: 'podcast', name: 'Clothesline Desk', backlog: true }
      })
    );
  });

  it('notifyPodcastIndexDialogResult reports updated episode count', () => {
    const open = vi.fn();
    notifyPodcastIndexDialogResult(
      { open } as never,
      { updated: true, episodeIds: ['a/1', 'a/2'] }
    );
    expect(open).toHaveBeenCalledWith('Podcast Indexed. 2 episodes updated', 'Ok', { duration: 10000 });
  });

  it('notifyPodcastIndexDialogResult reports not indexable', () => {
    const open = vi.fn();
    notifyPodcastIndexDialogResult({ open } as never, { podcastNotAutoIndex: true });
    expect(open).toHaveBeenCalledWith('Podcast not indexable', 'Ok', { duration: 10000 });
  });

  it('notifyPodcastIndexDialogResult reports already running and timed out', () => {
    const open = vi.fn();
    notifyPodcastIndexDialogResult({ open } as never, { alreadyRunning: true });
    expect(open).toHaveBeenCalledWith(
      'Podcast indexing already running. Try again shortly.',
      'Ok',
      { duration: 10000 }
    );
    open.mockClear();
    notifyPodcastIndexDialogResult({ open } as never, { timedOut: true });
    expect(open).toHaveBeenCalledWith(
      'Podcast indexing ran out of time. Anything it saved will appear shortly; try again later.',
      'Ok',
      { duration: 10000 }
    );
    open.mockClear();
    notifyPodcastIndexDialogResult(
      { open } as never,
      { timedOut: true, message: 'Api TimedOut next steps.' }
    );
    expect(open).toHaveBeenCalledWith('Api TimedOut next steps.', 'Ok', { duration: 10000 });
  });

  it('notifyPodcastIndexDialogResult prefers the Api usedPreview message on success (website#745)', () => {
    const open = vi.fn();
    notifyPodcastIndexDialogResult(
      { open } as never,
      {
        updated: true,
        usedPreview: true,
        message: 'Indexed the episodes found by the preview.',
        episodeIds: ['a/1']
      }
    );
    expect(open).toHaveBeenCalledWith(
      'Indexed the episodes found by the preview.',
      'Ok',
      { duration: 10000 }
    );
    expect(
      podcastIndexedSnackbarMessage({ updated: true, usedPreview: true }, 3)
    ).toBe('Podcast Indexed from your preview. 3 episodes updated');
  });

  it('openPodcastIndexDialog passes requirePreview only with backlog', () => {
    const open = vi.fn();
    openPodcastIndexDialog({ open } as never, 'Clothesline Desk', { backlog: true, requirePreview: true });
    expect(open).toHaveBeenLastCalledWith(
      IndexDialogComponent,
      expect.objectContaining({
        data: { kind: 'podcast', name: 'Clothesline Desk', backlog: true, requirePreview: true }
      })
    );
    openPodcastIndexDialog({ open } as never, 'Clothesline Desk', { requirePreview: true });
    expect(open).toHaveBeenLastCalledWith(
      IndexDialogComponent,
      expect.objectContaining({ data: { kind: 'podcast', name: 'Clothesline Desk' } })
    );
  });

  it('notifyPodcastIndexDialogResult shows the re-count message for previewExpired (the Api words, else the default) and not the already-running one', () => {
    const open = vi.fn();
    notifyPodcastIndexDialogResult(
      { open } as never,
      { previewExpired: true, message: 'The preview expired. Count again.' }
    );
    expect(open).toHaveBeenCalledWith('The preview expired. Count again.', 'Ok', { duration: 15000 });
    open.mockClear();
    notifyPodcastIndexDialogResult({ open } as never, { previewExpired: true });
    expect(open).toHaveBeenCalledWith(
      'The preview expired (previews are kept for 10 minutes). Count the backlog again before indexing.',
      'Ok',
      { duration: 15000 }
    );
    expect(open).not.toHaveBeenCalledWith(
      'Podcast indexing already running. Try again shortly.',
      expect.anything(),
      expect.anything()
    );
  });

  it('notifyPodcastIndexDialogResult offers Count again for previewExpired when a re-count handler is given, and runs it on action', () => {
    const action = new Subject<void>();
    const open = vi.fn(() => ({ onAction: () => action.asObservable() }));
    const onRecount = vi.fn();
    notifyPodcastIndexDialogResult({ open } as never, { previewExpired: true }, undefined, onRecount);
    expect(open).toHaveBeenCalledWith(
      'The preview expired (previews are kept for 10 minutes). Count the backlog again before indexing.',
      'Count again',
      { duration: 15000 }
    );
    expect(onRecount).not.toHaveBeenCalled();
    action.next();
    expect(onRecount).toHaveBeenCalledTimes(1);
  });

  it('notifyPodcastIndexDialogResult shows the Api message on a timed-out backlog index, and the default text without one', () => {
    const open = vi.fn();
    notifyPodcastIndexDialogResult(
      { open } as never,
      { timedOut: true, message: 'The backlog index ran out of time. Confirm again within 10 minutes.' }
    );
    expect(open).toHaveBeenCalledWith(
      'The backlog index ran out of time. Confirm again within 10 minutes.',
      'Ok',
      { duration: 10000 }
    );
  });

  it('notifyPodcastIndexDialogResult offers Review when updated episodes can be reviewed, and reviews those ids on action', () => {
    const action = new Subject<void>();
    const open = vi.fn(() => ({ onAction: () => action.asObservable() }));
    const onReview = vi.fn();
    notifyPodcastIndexDialogResult(
      { open } as never,
      { updated: true, episodeIds: ['a/1', 'a/2'] },
      onReview
    );
    expect(open).toHaveBeenCalledWith('Podcast Indexed. 2 episodes updated', 'Review', { duration: 10000 });
    expect(onReview).not.toHaveBeenCalled();
    action.next();
    expect(onReview).toHaveBeenCalledWith(['a/1', 'a/2']);
  });

  it('notifyPodcastIndexDialogResult keeps Ok when nothing was updated, even with a Review handler', () => {
    const open = vi.fn();
    const onReview = vi.fn();
    notifyPodcastIndexDialogResult({ open } as never, { updated: true, episodeIds: [] }, onReview);
    expect(open).toHaveBeenCalledWith('Podcast Indexed', 'Ok', { duration: 10000 });
  });
});

describe('confirmAndIndexPodcastBacklog', () => {
  function setup(
    confirm: { requirePreview: boolean } | false | undefined,
    indexResult?: unknown,
    options?: { onBeforeReviewNavigate?: () => void }
  ) {
    const action = new Subject<void>();
    const snackOpen = vi.fn(() => ({ onAction: () => action.asObservable() }));
    const dialogOpen = vi
      .fn()
      .mockReturnValueOnce({ afterClosed: () => of(confirm) })
      .mockReturnValueOnce({ afterClosed: () => of(indexResult) });
    const navigate = vi.fn();
    confirmAndIndexPodcastBacklog(
      { open: dialogOpen } as never,
      { open: snackOpen } as never,
      { navigate } as never,
      'Clothesline Desk',
      options
    );
    return { action, snackOpen, dialogOpen, navigate };
  }

  it('shows the confirmation for the podcast first, and runs the backlog index only after Confirm', () => {
    const { dialogOpen } = setup({ requirePreview: false }, { updated: true, episodeIds: [] });

    expect(dialogOpen.mock.calls[0][0]).toBe(IndexBacklogConfirmDialogComponent);
    expect(dialogOpen.mock.calls[0][1].data).toEqual({ podcastName: 'Clothesline Desk' });
    expect(dialogOpen.mock.calls[1][0]).toBe(IndexDialogComponent);
    expect(dialogOpen.mock.calls[1][1].data).toEqual({ kind: 'podcast', name: 'Clothesline Desk', backlog: true });
  });

  it('asks the index to require the preview when the confirmation was of a kept preview (requirePreview: true)', () => {
    const { dialogOpen } = setup({ requirePreview: true }, { updated: true, episodeIds: [] });

    expect(dialogOpen.mock.calls[1][0]).toBe(IndexDialogComponent);
    expect(dialogOpen.mock.calls[1][1].data).toEqual({
      kind: 'podcast',
      name: 'Clothesline Desk',
      backlog: true,
      requirePreview: true
    });
  });

  it('does not require a preview on the "Count unavailable - index anyway" path (requirePreview: false)', () => {
    const { dialogOpen } = setup({ requirePreview: false }, { updated: true, episodeIds: [] });

    expect(dialogOpen.mock.calls[1][1].data).toEqual({ kind: 'podcast', name: 'Clothesline Desk', backlog: true });
    expect(dialogOpen.mock.calls[1][1].data).not.toHaveProperty('requirePreview');
  });

  it('tells the curator to count again when the preview expired, and Count again reopens the confirmation', () => {
    const { action, snackOpen, dialogOpen } = setup(
      { requirePreview: true },
      { previewExpired: true, message: 'The preview expired. Count again.' }
    );

    expect(snackOpen).toHaveBeenCalledWith('The preview expired. Count again.', 'Count again', { duration: 15000 });
    expect(snackOpen).not.toHaveBeenCalledWith(
      'Podcast indexing already running. Try again shortly.',
      expect.anything(),
      expect.anything()
    );
    expect(dialogOpen).toHaveBeenCalledTimes(2);
    dialogOpen.mockReturnValueOnce({ afterClosed: () => of(false) });
    action.next();
    expect(dialogOpen).toHaveBeenCalledTimes(3);
    expect(dialogOpen.mock.calls[2][0]).toBe(IndexBacklogConfirmDialogComponent);
    expect(dialogOpen.mock.calls[2][1].data).toEqual({ podcastName: 'Clothesline Desk' });
  });

  it('still reports already running (not a re-count) for a 409 indexingInProgress', () => {
    const { snackOpen } = setup({ requirePreview: true }, { alreadyRunning: true });

    // Same copy as before; the action now offers to watch the running job (RPP #1668).
    expect(snackOpen).toHaveBeenCalledWith('Podcast indexing already running. Try again shortly.', 'Check progress', { duration: 10000 });
    expect(snackOpen).not.toHaveBeenCalledWith(expect.anything(), 'Count again', expect.anything());
  });

  it('shows the Api message for a timed-out backlog index (504)', () => {
    const { snackOpen } = setup(
      { requirePreview: true },
      { timedOut: true, message: 'The backlog index ran out of time. Confirm again within 10 minutes.' }
    );

    expect(snackOpen).toHaveBeenCalledWith(
      'The backlog index ran out of time. Confirm again within 10 minutes.',
      'Ok',
      { duration: 10000 }
    );
  });

  it('does nothing when the confirmation is cancelled or dismissed', () => {
    for (const confirm of [false as const, undefined]) {
      const { dialogOpen, snackOpen, navigate } = setup(confirm);

      expect(dialogOpen).toHaveBeenCalledTimes(1);
      expect(snackOpen).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    }
  });

  it('offers Resume on a Failed job and Resume re-runs the confirm with the same requirePreview (RPP #1668)', () => {
    const { action, snackOpen, dialogOpen } = setup(
      { requirePreview: true },
      {
        backlogFailed: true,
        backlogJob: { total: 100, processed: 30, saved: 30 },
        message: 'Progress is kept; confirm again to resume.'
      }
    );

    expect(snackOpen).toHaveBeenCalledWith(
      'The backlog index stopped after 30 of 100 episodes (30 saved). Progress is kept; confirm again to resume.',
      'Resume',
      { duration: 20000 }
    );
    dialogOpen.mockReturnValueOnce({ afterClosed: () => of(undefined) });
    action.next();
    expect(dialogOpen).toHaveBeenCalledTimes(3);
    expect(dialogOpen.mock.calls[2][0]).toBe(IndexDialogComponent);
    expect(dialogOpen.mock.calls[2][1].data).toEqual({
      kind: 'podcast',
      name: 'Clothesline Desk',
      backlog: true,
      requirePreview: true
    });
  });

  it('offers Check progress on indexingInProgress and opens the dialog in watch mode', () => {
    const { action, snackOpen, dialogOpen } = setup({ requirePreview: true }, { alreadyRunning: true });

    expect(snackOpen).toHaveBeenCalledWith('Podcast indexing already running. Try again shortly.', 'Check progress', { duration: 10000 });
    dialogOpen.mockReturnValueOnce({ afterClosed: () => of(undefined) });
    action.next();
    expect(dialogOpen.mock.calls[2][1].data).toEqual({
      kind: 'podcast',
      name: 'Clothesline Desk',
      backlog: true,
      watchJob: true
    });
  });

  it('shows the final counts of a Completed job with no Review (the job carries no episode ids)', () => {
    const { snackOpen } = setup(
      { requirePreview: true },
      { updated: true, backlogJob: { total: 100, processed: 100, saved: 97 } }
    );

    expect(snackOpen).toHaveBeenCalledWith('Backlog indexed. 97 episodes saved of 100', 'Ok', { duration: 10000 });
  });

  it('reports a job closed in the background, and a watch that found no job', () => {
    expect(setup({ requirePreview: true }, { backlogInBackground: true }).snackOpen).toHaveBeenCalledWith(
      'The backlog index continues in the background. Choose Index backlog again to check its progress.',
      'Ok',
      { duration: 10000 }
    );
    expect(setup({ requirePreview: true }, { noBacklogJob: true }).snackOpen).toHaveBeenCalledWith(
      'No backlog index is running for this podcast.',
      'Ok',
      { duration: 10000 }
    );
  });

  it('offers Review after the index and opens the updated episodes in the review route', () => {
    const { action, snackOpen, navigate } = setup({ requirePreview: false }, { updated: true, episodeIds: ['p/e1', 'p/e2'] });

    expect(snackOpen).toHaveBeenCalledWith('Podcast Indexed. 2 episodes updated', 'Review', { duration: 10000 });
    action.next();
    expect(navigate).toHaveBeenCalledWith(['/episodes', JSON.stringify(['p/e1', 'p/e2'])]);
  });

  it('closes the parent Edit/Add dialog before navigating when Review is clicked (#738 A1)', () => {
    const onBeforeReviewNavigate = vi.fn();
    const { action, navigate } = setup(
      { requirePreview: false },
      { updated: true, episodeIds: ['p/e1'] },
      { onBeforeReviewNavigate }
    );

    expect(onBeforeReviewNavigate).not.toHaveBeenCalled();
    action.next();
    expect(onBeforeReviewNavigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(['/episodes', JSON.stringify(['p/e1'])]);
  });

  it('reports a timed-out index with Ok and does not open a review', () => {
    const { snackOpen, navigate } = setup({ requirePreview: false }, { timedOut: true });

    expect(snackOpen).toHaveBeenCalledWith(
      'Podcast indexing ran out of time. Anything it saved will appear shortly; try again later.',
      'Ok',
      { duration: 10000 }
    );
    expect(navigate).not.toHaveBeenCalled();
  });
});