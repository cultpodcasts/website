import { EditEpisodeDialogResponse } from './edit-episode-dialog-response.interface';
import { playableEditResultMessage } from './catalogue-playable-edit';
import { CataloguePlayableKind } from './catalogue-playable-kind.enum';
import { EditPlayableDialogResponse } from './playable-edit.interface';
import { episodeEditResultMessage } from './social-retract-result';
import { withoutTweetDeleteOutcome } from './untweet-fallback-dialog/untweet-fallback.util';

/** website#885 (RPP#1937 D10): the 202 of an edit that changed nothing carries noChange. */
describe('edit result message when the server says nothing changed', () => {
  const saved = (response: object | null) => ({ updated: true, response }) as EditEpisodeDialogResponse & EditPlayableDialogResponse;
  const messages = (response: object | null) => [
    episodeEditResultMessage(saved(response)),
    playableEditResultMessage(CataloguePlayableKind.TvShowEpisode, saved(response)),
    playableEditResultMessage(CataloguePlayableKind.NewsReport, saved(response)),
    playableEditResultMessage(CataloguePlayableKind.Film, saved(response))
  ];

  it('says so for an episode, TV episode, news report and film', () => {
    expect(messages({ noChange: true })).toEqual(Array(4).fill('Nothing changed'));
  });

  it('says the item was updated when the property is absent', () => {
    const updated = ['Episode updated', 'TV episode updated', 'News report updated', 'Film updated'];
    expect(messages({})).toEqual(updated);
    expect(messages(null)).toEqual(updated);
  });

  it('does not say it once the curator has marked the item un-tweeted after a failed delete', () => {
    const resolved = withoutTweetDeleteOutcome({ noChange: true, tweetDeleted: false } as unknown as Parameters<typeof withoutTweetDeleteOutcome>[0]);
    expect(messages(resolved)).toEqual(['Episode updated', 'TV episode updated', 'News report updated', 'Film updated']);
  });

  it('keeps the failed post delete message ahead of it', () => {
    for (const message of messages({ noChange: true, tweetDeleted: false })) {
      expect(message).toContain('Could not delete tweet');
    }
    for (const message of messages({ noChange: true, blueskyPostDeleted: false })) {
      expect(message).toContain('Could not delete Bluesky post');
    }
  });
});
