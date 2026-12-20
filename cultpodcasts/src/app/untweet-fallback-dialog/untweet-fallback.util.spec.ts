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

describe('parseTweetReference edge cases (RPP#1936 review)', () => {
  const id25 = '1'.repeat(25);
  const id26 = '1'.repeat(26);

  it('caps the id at 25 digits, bare and inside a URL', () => {
    expect(parseTweetReference(id25)).toBe(id25);
    expect(parseTweetReference(id26)).toBeNull();
    expect(parseTweetReference(`https://x.com/someone/status/${id25}`)).toBe(id25);
    expect(parseTweetReference(`https://x.com/someone/status/${id26}`)).toBeNull();
  });

  it('rejects non-ASCII digits', () => {
    expect(parseTweetReference('\u0661\u0662')).toBeNull();
    expect(parseTweetReference('https://x.com/someone/status/\u0661\u0662')).toBeNull();
  });

  it('rejects ids that are zero or start with zero', () => {
    for (const text of ['0', '000', '0123', 'https://x.com/someone/status/0', 'https://x.com/someone/status/012']) {
      expect(parseTweetReference(text), text).toBeNull();
    }
  });

  it('treats a backslash like a slash; a userinfo-style detour before the status path is not a status link', () => {
    expect(parseTweetReference('https://x.com\\@evil.example/someone/status/1850000000000000001')).toBeNull();
    const id = parseTweetReference('https://x.com\\someone/status/1850000000000000001');
    expect(id).toBe('1850000000000000001');
    expect(xStatusDeleteUrl(id!)).toBe('https://x.com/i/web/status/1850000000000000001');
  });

  it('accepts an uppercase host and a port (the link is rebuilt from the id)', () => {
    expect(parseTweetReference('https://X.COM/Someone/status/42')).toBe('42');
    expect(parseTweetReference('x.com:8080/someone/status/42')).toBe('42');
  });

  it('rejects a trailing-dot host', () => {
    expect(parseTweetReference('https://x.com./someone/status/42')).toBeNull();
  });

  it('accepts the /i/status/<id> form', () => {
    expect(parseTweetReference('https://x.com/i/status/42')).toBe('42');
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
