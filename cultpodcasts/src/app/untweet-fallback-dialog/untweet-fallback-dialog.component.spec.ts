import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ApiEpisode } from '../api-episode.interface';
import { EpisodeUpdateService } from '../episode-update.service';
import { UntweetFallbackDialogComponent } from './untweet-fallback-dialog.component';
import type { UntweetFallbackData } from './untweet-fallback.util';

describe('UntweetFallbackDialogComponent (RPP#1936)', () => {
  const postId = '1850000000000000001';
  const episode = { id: 'ep-1', title: 'Synthetic Episode', tweeted: true } as ApiEpisode;
  const refreshed = { id: 'ep-1', title: 'Synthetic Episode', tweeted: false } as ApiEpisode;

  let close: ReturnType<typeof vi.fn>;
  let fetchEpisode: ReturnType<typeof vi.fn>;
  let markUnTweeted: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<UntweetFallbackDialogComponent>;

  async function configure(data: Partial<UntweetFallbackData> = {}) {
    close = vi.fn();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [UntweetFallbackDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: { close } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: { episodeId: episode.id, tweetDeleteFailure: 'TooManyRequests', tweetPostId: postId, ...data }
        },
        { provide: EpisodeUpdateService, useValue: { fetchEpisode, markUnTweeted } }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(UntweetFallbackDialogComponent);
    fixture.detectChanges();
  }

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  async function settle(): Promise<void> {
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
    }
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const buttonByText = (re: RegExp) =>
    Array.from(el().querySelectorAll('button')).find(b => re.test(b.textContent ?? '')) as HTMLButtonElement;
  const markButton = () => buttonByText(/Mark as un-tweeted|Marking/);
  const closeButton = () => buttonByText(/^\s*Close\s*$/);
  const deleteLink = () => el().querySelector('a[data-testid="delete-manually"]') as HTMLAnchorElement | null;
  const confirmBox = () => el().querySelector('input[type="checkbox"]') as HTMLInputElement;
  const pasteInput = () => el().querySelector('input[type="text"]') as HTMLInputElement | null;

  async function tickConfirm() {
    confirmBox().click();
    await settle();
  }

  async function paste(text: string) {
    const input = pasteInput()!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  beforeEach(() => {
    fetchEpisode = vi.fn().mockResolvedValue(episode);
    markUnTweeted = vi.fn().mockResolvedValue(refreshed);
  });

  it('explains an X quota failure and that the tweeted flag was left set', async () => {
    await configure({ tweetDeleteFailure: 'TooManyRequests' });
    const text = el().textContent ?? '';
    expect(text).toMatch(/quota|too many requests/i);
    expect(text).toMatch(/still set|left/i);
  });

  it('explains a generic X error differently from the quota', async () => {
    await configure({ tweetDeleteFailure: 'Failed' });
    const text = el().textContent ?? '';
    expect(text).toMatch(/error/i);
    expect(text).not.toMatch(/quota/i);
  });

  it('offers Delete manually as a new-tab, noopener link to the stored post on x.com', async () => {
    await configure();
    const link = deleteLink()!;
    expect(link.textContent).toContain('Delete manually');
    expect(link.href).toBe(`https://x.com/i/web/status/${postId}`);
    expect(link.target).toBe('_blank');
    expect(link.rel).toContain('noopener');
    expect(pasteInput()).toBeNull();
  });

  it('keeps Mark as un-tweeted disabled until the curator confirms the post is really deleted, and PATCHes nothing before then', async () => {
    await configure();
    expect(markButton().textContent?.trim()).toBe('Mark as un-tweeted');
    expect(markButton().disabled).toBe(true);

    markButton().click();
    await settle();
    expect(fetchEpisode).not.toHaveBeenCalled();
    expect(markUnTweeted).not.toHaveBeenCalled();

    await tickConfirm();
    expect(markButton().disabled).toBe(false);

    await tickConfirm();
    expect(markButton().disabled).toBe(true);
  });

  it('after confirming, GETs the episode, PATCHes markUnTweeted via the service and closes with the re-read episode', async () => {
    await configure();
    await tickConfirm();

    markButton().click();
    await settle();

    expect(fetchEpisode).toHaveBeenCalledWith('ep-1');
    expect(markUnTweeted).toHaveBeenCalledWith(episode);
    expect(fetchEpisode.mock.invocationCallOrder[0]).toBeLessThan(markUnTweeted.mock.invocationCallOrder[0]);
    expect(close).toHaveBeenCalledWith({ markedUnTweeted: true, episode: refreshed });
  });

  it('shows a spinner and a Marking label, disables both buttons and the checkbox while saving', async () => {
    const patch = deferred<ApiEpisode>();
    markUnTweeted.mockReturnValue(patch.promise);
    await configure();
    await tickConfirm();

    markButton().click();
    await settle();

    expect(el().querySelector('mat-spinner')).not.toBeNull();
    expect(markButton().textContent?.trim()).toBe('Marking…');
    expect(markButton().disabled).toBe(true);
    expect(closeButton().disabled).toBe(true);
    expect(confirmBox().disabled).toBe(true);
    expect(close).not.toHaveBeenCalled();

    patch.resolve(refreshed);
    await settle();
    expect(close).toHaveBeenCalledWith({ markedUnTweeted: true, episode: refreshed });
  });

  it('ignores a second Mark as un-tweeted while the first is in flight', async () => {
    const patch = deferred<ApiEpisode>();
    markUnTweeted.mockReturnValue(patch.promise);
    await configure();
    await tickConfirm();

    const first = fixture.componentInstance.markAsUnTweeted();
    const second = fixture.componentInstance.markAsUnTweeted();
    patch.resolve(refreshed);
    await Promise.all([first, second]);

    expect(fetchEpisode).toHaveBeenCalledTimes(1);
    expect(markUnTweeted).toHaveBeenCalledTimes(1);
  });

  it('never marks when called without the confirmation', async () => {
    await configure();
    await fixture.componentInstance.markAsUnTweeted();
    expect(markUnTweeted).not.toHaveBeenCalled();
  });

  it('shows an error, re-enables the buttons and allows a retry when marking fails', async () => {
    markUnTweeted.mockRejectedValueOnce(new Error('synthetic failure'));
    await configure();
    await tickConfirm();

    markButton().click();
    await settle();

    expect(el().textContent).toContain('Could not mark as un-tweeted. Try again.');
    expect(el().querySelector('mat-spinner')).toBeNull();
    expect(markButton().disabled).toBe(false);
    expect(closeButton().disabled).toBe(false);
    expect(close).not.toHaveBeenCalled();

    markButton().click();
    await settle();
    expect(close).toHaveBeenCalledWith({ markedUnTweeted: true, episode: refreshed });
  });

  it('Close closes without marking', async () => {
    await configure();
    closeButton().click();
    expect(close).toHaveBeenCalledWith({ closed: true });
    expect(markUnTweeted).not.toHaveBeenCalled();
  });

  describe('no stored post id', () => {
    it('says so plainly, shows no Delete manually link yet and asks for a tweet URL or id', async () => {
      await configure({ tweetPostId: null });
      expect(el().textContent).toMatch(/no tweet id is stored/i);
      expect(deleteLink()).toBeNull();
      expect(pasteInput()).not.toBeNull();
    });

    it('opens a pasted x.com status URL (normalised to the id) in a new tab', async () => {
      await configure({ tweetPostId: null });
      await paste(`https://twitter.com/someone/status/${postId}?s=20`);
      const link = deleteLink()!;
      expect(link.href).toBe(`https://x.com/i/web/status/${postId}`);
      expect(link.target).toBe('_blank');
      expect(link.rel).toContain('noopener');
      expect(el().querySelector('[role="alert"]')).toBeNull();
    });

    it('opens a pasted digits-only id', async () => {
      await configure({ tweetPostId: null });
      await paste(postId);
      expect(deleteLink()!.href).toBe(`https://x.com/i/web/status/${postId}`);
    });

    it('rejects a non-x.com host: no link, an error message, input marked invalid', async () => {
      await configure({ tweetPostId: null });
      await paste(`https://evil.example/someone/status/${postId}`);
      expect(deleteLink()).toBeNull();
      expect(el().querySelector('[role="alert"]')?.textContent).toMatch(/x\.com|twitter\.com/);
      expect(pasteInput()!.getAttribute('aria-invalid')).toBe('true');
    });

    it('still requires the deleted confirmation before Mark as un-tweeted', async () => {
      await configure({ tweetPostId: null });
      expect(markButton().disabled).toBe(true);
      await tickConfirm();
      expect(markButton().disabled).toBe(false);
    });
  });

  describe('accessibility', () => {
    it('points aria-describedby at hint elements that exist (checkbox, and the paste field)', async () => {
      await configure({ tweetPostId: null });
      for (const control of [confirmBox(), pasteInput()!]) {
        const ids = (control.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
        expect(ids.length).toBeGreaterThan(0);
        for (const hintId of ids) {
          expect(el().querySelector(`#${hintId}`), hintId).not.toBeNull();
        }
      }
    });

    it('describes the disabled Mark as un-tweeted button with the existing hint, so the reason it is disabled is announced', async () => {
      await configure();
      expect(markButton().disabled).toBe(true);
      const ids = (markButton().getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
      expect(ids).toContain('untweet-fallback-confirm-hint');
      for (const hintId of ids) {
        expect(el().querySelector(`#${hintId}`), hintId).not.toBeNull();
      }
    });

    it('tells screen-reader users that Delete manually opens a new tab', async () => {
      await configure();
      expect(deleteLink()!.textContent).toContain('(opens in a new tab)');
      expect(deleteLink()!.querySelector('.visually-hidden')).not.toBeNull();
    });

    it('labels the checkbox and the paste field', async () => {
      await configure({ tweetPostId: null });
      expect(confirmBox().labels?.length).toBeGreaterThan(0);
      expect(pasteInput()!.labels?.length).toBeGreaterThan(0);
    });

    it('has a focusable heading for the dialog to focus on open', async () => {
      await configure();
      const heading = el().querySelector('#untweet-fallback-title') as HTMLElement;
      expect(heading).not.toBeNull();
      expect(heading.getAttribute('tabindex')).toBe('-1');
    });
  });
});

describe('openUntweetFallbackDialog (RPP#1936)', () => {
  it('opens the dialog with the data, focus on the heading, a described-by id and click-away disabled', async () => {
    const { openUntweetFallbackDialog } = await import('./untweet-fallback-dialog.component');
    const afterClosed = vi.fn(() => ({ pipe: undefined }));
    const open = vi.fn(() => ({ afterClosed }));
    const data: UntweetFallbackData = { episodeId: 'e1', tweetDeleteFailure: 'Failed', tweetPostId: null };
    openUntweetFallbackDialog({ open } as never, data);
    expect(open).toHaveBeenCalledWith(UntweetFallbackDialogComponent, expect.objectContaining({
      data,
      disableClose: true,
      autoFocus: '#untweet-fallback-title',
      restoreFocus: true,
      ariaDescribedBy: 'untweet-fallback-desc'
    }));
  });
});
