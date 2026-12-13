import {
  isXBudgetExhausted,
  TWEET_FAILURE_USAGE_CAPPED,
  type EpisodePublishResponse
} from './episode-publish-response.interface';

describe('isXBudgetExhausted', () => {
  function resp(overrides: Partial<EpisodePublishResponse> = {}): EpisodePublishResponse {
    return { podcastId: 'pod-a', ...overrides };
  }

  it('returns true when tweetFailureReason is usage-capped', () => {
    expect(isXBudgetExhausted(resp({ tweetFailureReason: TWEET_FAILURE_USAGE_CAPPED }))).toBe(true);
  });

  it('returns false when tweetFailureReason is another value', () => {
    expect(isXBudgetExhausted(resp({ tweetFailureReason: 'other' }))).toBe(false);
  });

  it('returns false when tweetFailureReason is absent', () => {
    expect(isXBudgetExhausted(resp())).toBe(false);
  });

  it('returns false for undefined or null', () => {
    expect(isXBudgetExhausted(undefined)).toBe(false);
    expect(isXBudgetExhausted(null)).toBe(false);
  });
});
