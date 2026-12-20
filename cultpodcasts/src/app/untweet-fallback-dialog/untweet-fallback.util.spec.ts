import {
  parseTweetReference,
  untweetFallbackDataFrom,
  withoutTweetDeleteOutcome,
  xStatusDeleteUrl
} from './untweet-fallback.util';

describe('parseTweetReference (RPP#1936)', () => {
  const id = '1850000000000000001';

  it('accepts a digits-only id', () => {
    expect(parseTweetReference(id)).toBe(id);
    expect(parseTweetReference(`  ${id}  `)).toBe(id);
  });

  it('accepts x.com and twitter.com status URLs, with or without a scheme, www or mobile, query and fragment', () => {
    for (const url of [
      `https://x.com/someone/status/${id}`,
      `https://www.x.com/someone/status/${id}?s=20&t=abc#frag`,
      `http://twitter.com/someone/status/${id}`,
      `https://mobile.twitter.com/someone/statuses/${id}`,
      `https://x.com/i/web/status/${id}`,
      `x.com/someone/status/${id}`,
      `twitter.com/someone/status/${id}/`
    ]) {
      expect(parseTweetReference(url), url).toBe(id);
    }
  });

  it('rejects any other host, including look-alikes and credentials tricks', () => {
    for (const url of [
      `https://example.com/someone/status/${id}`,
      `https://x.com.evil.example/someone/status/${id}`,
      `https://evilx.com/someone/status/${id}`,
      `https://x.com@evil.example/someone/status/${id}`,
      `https://evil.example/x.com/status/${id}`,
      `javascript:alert(1)//x.com/status/${id}`,
      `ftp://x.com/someone/status/${id}`
    ]) {
      expect(parseTweetReference(url), url).toBeNull();
    }
  });

  it('rejects empty, non-numeric and non-status input', () => {
    for (const text of ['', '   ', 'abc', '12ab', 'https://x.com/someone', 'https://x.com/someone/status/abc', '-5', '1.5']) {
      expect(parseTweetReference(text), text).toBeNull();
    }
    expect(parseTweetReference(null)).toBeNull();
    expect(parseTweetReference(undefined)).toBeNull();
  });
});

describe('xStatusDeleteUrl', () => {
  it('builds the x.com web status URL from a validated id', () => {
    expect(xStatusDeleteUrl('1850000000000000001')).toBe('https://x.com/i/web/status/1850000000000000001');
  });
});

describe('untweetFallbackDataFrom', () => {
  it('is null when the response has no failure', () => {
    expect(untweetFallbackDataFrom('e1', null)).toBeNull();
    expect(untweetFallbackDataFrom('e1', undefined)).toBeNull();
    expect(untweetFallbackDataFrom('e1', { tweetDeleted: true, blueskyPostDeleted: null, searchIndexerState: null })).toBeNull();
  });

  it('carries the failure and the stored post id', () => {
    expect(untweetFallbackDataFrom('e1', {
      tweetDeleted: false, tweetDeleteFailure: 'TooManyRequests', tweetPostId: '123',
      blueskyPostDeleted: null, searchIndexerState: null
    })).toEqual({ episodeId: 'e1', tweetDeleteFailure: 'TooManyRequests', tweetPostId: '123' });
  });

  it('treats an absent or non-numeric post id as none stored', () => {
    expect(untweetFallbackDataFrom('e1', {
      tweetDeleted: false, tweetDeleteFailure: 'Failed', blueskyPostDeleted: null, searchIndexerState: null
    })).toEqual({ episodeId: 'e1', tweetDeleteFailure: 'Failed', tweetPostId: null });
    expect(untweetFallbackDataFrom('e1', {
      tweetDeleted: false, tweetDeleteFailure: 'Failed', tweetPostId: 'not-an-id', blueskyPostDeleted: null, searchIndexerState: null
    })?.tweetPostId).toBeNull();
  });
});

describe('withoutTweetDeleteOutcome', () => {
  it('drops the tweet failure members once the curator marked the item un-tweeted, so no stale "could not delete" snack shows', () => {
    expect(withoutTweetDeleteOutcome({
      tweetDeleted: false, tweetDeleteFailure: 'Failed', tweetPostId: '1', blueskyPostDeleted: true, searchIndexerState: 'Executed'
    })).toEqual({ tweetDeleted: null, blueskyPostDeleted: true, searchIndexerState: 'Executed' });
  });
});
