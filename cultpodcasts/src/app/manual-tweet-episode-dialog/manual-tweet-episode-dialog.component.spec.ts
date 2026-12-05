import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ApiEpisode } from '../api-episode.interface';
import { EpisodeUpdateService } from '../episode-update.service';
import {
  X_BUDGET_EXHAUSTED_MESSAGE,
  X_CONSOLE_URL,
  type ManualTweetDialogData
} from './manual-tweet-dialog-data';
import { ManualTweetEpisodeDialogComponent } from './manual-tweet-episode-dialog.component';

describe('ManualTweetEpisodeDialogComponent', () => {
  const episode = { id: 'ep-1', title: 'Synthetic Episode', tweeted: false } as ApiEpisode;

  let close: ReturnType<typeof vi.fn>;
  let fetchEpisode: ReturnType<typeof vi.fn>;
  let markTweeted: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<ManualTweetEpisodeDialogComponent>;

  async function configure(data: Partial<ManualTweetDialogData> = {}) {
    close = vi.fn();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [ManualTweetEpisodeDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: { close } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: { tweet: 'Synthetic tweet text', episodeId: episode.id, ...data }
        },
        { provide: EpisodeUpdateService, useValue: { fetchEpisode, markTweeted } }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(ManualTweetEpisodeDialogComponent);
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
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const spinner = () => el().querySelector('mat-spinner');
  const markButton = () =>
    Array.from(el().querySelectorAll('button')).find(b => /Mark As Tweeted|Marking/.test(b.textContent ?? ''))!;
  const closeButton = () =>
    Array.from(el().querySelectorAll('button')).find(b => (b.textContent ?? '').trim() === 'Close')!;

  beforeEach(() => {
    fetchEpisode = vi.fn();
    markTweeted = vi.fn();
  });

  it('shows no spinner and an enabled Mark As Tweeted button before marking starts', async () => {
    await configure();

    expect(spinner()).toBeNull();
    expect(markButton().textContent?.trim()).toBe('Mark As Tweeted');
    expect(markButton().disabled).toBe(false);
    expect(closeButton().disabled).toBe(false);
  });

  it('renders a spinner and a Marking label, and disables both buttons, while the fetch and PATCH are awaited', async () => {
    const fetch = deferred<ApiEpisode>();
    const patch = deferred<ApiEpisode>();
    fetchEpisode.mockReturnValue(fetch.promise);
    markTweeted.mockReturnValue(patch.promise);
    await configure();

    markButton().click();
    await settle();

    expect(spinner()).not.toBeNull();
    expect(markButton().textContent?.trim()).toBe('Marking…');
    expect(markButton().disabled).toBe(true);
    expect(closeButton().disabled).toBe(true);

    fetch.resolve(episode);
    await settle();

    expect(spinner()).not.toBeNull();
    expect(close).not.toHaveBeenCalled();

    patch.resolve(episode);
    await settle();

    expect(markTweeted).toHaveBeenCalledWith(episode);
    expect(close).toHaveBeenCalledWith({ updated: true });
    expect(spinner()).toBeNull();
  });

  it('ignores a second Mark As Tweeted while the first is in flight', async () => {
    const fetch = deferred<ApiEpisode>();
    fetchEpisode.mockReturnValue(fetch.promise);
    markTweeted.mockResolvedValue(episode);
    await configure();

    const first = fixture.componentInstance.markAsTweeted();
    const second = fixture.componentInstance.markAsTweeted();
    fetch.resolve(episode);
    await Promise.all([first, second]);

    expect(fetchEpisode).toHaveBeenCalledTimes(1);
    expect(markTweeted).toHaveBeenCalledTimes(1);
  });

  it('removes the spinner, shows the error and re-enables the buttons when marking fails', async () => {
    const fetch = deferred<ApiEpisode>();
    fetchEpisode.mockReturnValue(fetch.promise);
    await configure();

    markButton().click();
    await settle();
    expect(spinner()).not.toBeNull();

    fetch.reject(new Error('synthetic failure'));
    await settle();

    expect(spinner()).toBeNull();
    expect(el().textContent).toContain('An error occured.');
    expect(markButton().textContent?.trim()).toBe('Mark As Tweeted');
    expect(markButton().disabled).toBe(false);
    expect(closeButton().disabled).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  it('shows the X budget-exhausted message and console link when xBudgetExhausted is set (website#744)', async () => {
    await configure({ xBudgetExhausted: true });

    expect(el().textContent).toContain(X_BUDGET_EXHAUSTED_MESSAGE);
    const link = el().querySelector(`a[href="${X_CONSOLE_URL}"]`) as HTMLAnchorElement | null;
    expect(link).not.toBeNull();
    expect(link!.textContent?.trim()).toBe('X console');
    expect(link!.target).toBe('_blank');
    expect(link!.rel).toContain('noopener');
  });

  it('omits the X budget message when xBudgetExhausted is not set', async () => {
    await configure();

    expect(el().textContent).not.toContain(X_BUDGET_EXHAUSTED_MESSAGE);
    expect(el().querySelector(`a[href="${X_CONSOLE_URL}"]`)).toBeNull();
  });

  it('clears a previous error when marking is retried', async () => {
    fetchEpisode.mockRejectedValueOnce(new Error('synthetic failure'));
    await configure();

    markButton().click();
    await settle();
    expect(el().textContent).toContain('An error occured.');

    const fetch = deferred<ApiEpisode>();
    fetchEpisode.mockReturnValueOnce(fetch.promise);
    markButton().click();
    await settle();

    expect(el().textContent).not.toContain('An error occured.');
    expect(spinner()).not.toBeNull();

    fetch.reject(new Error('synthetic failure'));
    await settle();
  });
});
