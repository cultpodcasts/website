import { of } from 'rxjs';
import type { ApiEpisode } from '../api-episode.interface';
import { untweetWithFallback } from './untweet-with-fallback';

describe('untweetWithFallback (RPP#1936, shared by both episode lists)', () => {
  const row = { id: 'e1', tweeted: true } as ApiEpisode;
  const reread = { id: 'e1', tweeted: true, title: 'GET body' } as ApiEpisode;
  const marked = { id: 'e1', tweeted: false } as ApiEpisode;

  function setup(outcome: object, dialogResult?: unknown, openThrows = false) {
    const untweet = vi.fn().mockResolvedValue(outcome);
    const open = vi.fn(() => {
      if (openThrows) {
        throw new Error('dialog failed');
      }
      return { afterClosed: () => of(dialogResult) };
    });
    const bind = vi.fn();
    return { untweet, open, bind, run: () => untweetWithFallback({ untweet } as never, { open } as never, row, bind) };
  }

  it('binds the GET body and returns it, opening nothing, when X deleted the tweet', async () => {
    const s = setup({ episode: reread, tweetDeleteFailure: null, tweetPostId: null });
    expect(await s.run()).toBe(reread);
    expect(s.bind).toHaveBeenCalledWith(reread);
    expect(s.open).not.toHaveBeenCalled();
  });

  it('binds the GET body before the dialog opens, and returns it when the dialog is dismissed', async () => {
    const s = setup({ episode: reread, tweetDeleteFailure: 'TooManyRequests', tweetPostId: '42' }, { closed: true });
    expect(await s.run()).toBe(reread);
    expect(s.bind).toHaveBeenCalledWith(reread);
    expect(s.bind.mock.invocationCallOrder[0]).toBeLessThan(s.open.mock.invocationCallOrder[0]);
    expect((s.open.mock.calls[0] as unknown[])[1]).toMatchObject({
      data: { episodeId: 'e1', tweetDeleteFailure: 'TooManyRequests', tweetPostId: '42' }
    });
  });

  it('returns the dialog\'s re-read episode after Mark as un-tweeted', async () => {
    const s = setup({ episode: reread, tweetDeleteFailure: 'Failed', tweetPostId: null }, { markedUnTweeted: true, episode: marked });
    expect(await s.run()).toBe(marked);
  });

  it('rejects when the dialog cannot open, so the caller can report it', async () => {
    const s = setup({ episode: reread, tweetDeleteFailure: 'Failed', tweetPostId: null }, undefined, true);
    await expect(s.run()).rejects.toThrow('dialog failed');
  });
});
