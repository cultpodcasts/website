import { describe, expect, it } from 'vitest';
import { blueskyHandleError, normaliseHandles, normaliseHashTags, twitterHandleError } from './social-handles.util';

describe('normaliseHandles (mirror of the server rule, website#791)', () => {
  it('prefixes a bare handle with @', () => {
    expect(normaliseHandles('sheffieldstar')).toBe('@sheffieldstar');
  });

  it('is idempotent: a valid @name is unchanged', () => {
    expect(normaliseHandles('@sheffieldstar')).toBe('@sheffieldstar');
    expect(normaliseHandles(normaliseHandles('a b'))).toBe('@a @b');
  });

  it('keeps null, undefined and blank as empty', () => {
    expect(normaliseHandles(null)).toBe('');
    expect(normaliseHandles(undefined)).toBe('');
    expect(normaliseHandles('   ')).toBe('');
  });

  it('splits on whitespace and commas and rejoins with single spaces', () => {
    expect(normaliseHandles('  one,two   @three ,four ')).toBe('@one @two @three @four');
  });

  it('strips every leading @ then adds exactly one', () => {
    expect(normaliseHandles('@@name')).toBe('@name');
  });

  it('drops a lone @', () => {
    expect(normaliseHandles('@ @name @')).toBe('@name');
    expect(normaliseHandles('@')).toBe('');
  });

  it('turns x.com and twitter.com profile URLs into the handle', () => {
    expect(normaliseHandles('https://x.com/sheffieldstar')).toBe('@sheffieldstar');
    expect(normaliseHandles('https://www.twitter.com/sheffieldstar/status/1?s=20')).toBe('@sheffieldstar');
    expect(normaliseHandles('twitter.com/@sheffieldstar')).toBe('@sheffieldstar');
  });

  it('turns a bsky.app profile URL into the @ handle', () => {
    expect(normaliseHandles('https://bsky.app/profile/name.bsky.social', 'bluesky')).toBe('@name.bsky.social');
  });

  it('a dotted Bluesky handle gets only a leading @ (no suffix is ever appended)', () => {
    expect(normaliseHandles('name.bsky.social', 'bluesky')).toBe('@name.bsky.social');
    expect(normaliseHandles('@name.bsky.social', 'bluesky')).toBe('@name.bsky.social');
    expect(normaliseHandles('my.domain.com', 'bluesky')).toBe('@my.domain.com');
  });

  it('a bare Bluesky name keeps only an @; it is flagged invalid, never given .bsky.social', () => {
    expect(normaliseHandles('name', 'bluesky')).toBe('@name');
    expect(normaliseHandles('@name', 'bluesky')).toBe('@name');
  });

  it('a trailing dot is stripped from every Bluesky token (not only bsky.app URLs)', () => {
    expect(normaliseHandles('jane.bsky.social.', 'bluesky')).toBe('@jane.bsky.social');
    expect(normaliseHandles('@jane.bsky.social. @b.example.com..', 'bluesky')).toBe('@jane.bsky.social @b.example.com');
  });

  it('a trailing dot on a Bluesky handle is stripped', () => {
    expect(normaliseHandles('name.bsky.social.', 'bluesky')).toBe('@name.bsky.social');
    expect(blueskyHandleError('name.bsky.social.')).toBeNull();
  });

  it('an x.com URL is not turned into a Twitter name in a Bluesky field', () => {
    expect(normaliseHandles('https://x.com/foo', 'bluesky')).not.toBe('@foo');
    expect(blueskyHandleError('https://x.com/foo')).not.toBeNull();
  });

  it("with network 'any' (the Twitter field of podcast dialogs) an x.com URL becomes the Twitter name", () => {
    expect(normaliseHandles('https://x.com/foo')).toBe('@foo');
  });

  for (const path of ['intent/tweet', 'home', 'search?q=a', 'i/flow/login', 'hashtag/x', 'share', 'explore', 'settings', 'notifications', 'messages', 'login', 'signup', 'compose/post', 'tos', 'privacy', 'about', 'download', 'lists', 'topics']) {
    it(`twitter.com and x.com /${path} is a page, not a profile: invalid as a Twitter handle`, () => {
      expect(twitterHandleError(`https://twitter.com/${path}`)).not.toBeNull();
      expect(twitterHandleError(`https://x.com/${path}`)).not.toBeNull();
      expect(normaliseHandles(`x.com/${path}`)).not.toBe(`@${path.split(/[/?]/)[0]}`);
    });
  }

  it('collapses duplicates ignoring case, keeping the first spelling', () => {
    expect(normaliseHandles('@Star star @STAR @other')).toBe('@Star @other');
  });
});

describe('normaliseHashTags', () => {
  it('prefixes a bare tag and is idempotent', () => {
    expect(normaliseHashTags('sheffield')).toBe('#sheffield');
    expect(normaliseHashTags('#sheffield')).toBe('#sheffield');
  });

  it('uses exactly one #, drops a lone #, dedupes ignoring case', () => {
    expect(normaliseHashTags('##a # #A, b')).toBe('#a #b');
  });

  it('keeps blank as empty', () => {
    expect(normaliseHashTags(null)).toBe('');
    expect(normaliseHashTags('  ')).toBe('');
  });
});

describe('twitterHandleError', () => {
  it('accepts blank and valid handles', () => {
    expect(twitterHandleError('')).toBeNull();
    expect(twitterHandleError('@name_1 @other')).toBeNull();
    expect(twitterHandleError('name')).toBeNull();
  });

  it('rejects invalid characters and names over 15 characters', () => {
    expect(twitterHandleError('@bad-name')).toContain('@bad-name');
    expect(twitterHandleError('@name.example.com')).not.toBeNull();
    expect(twitterHandleError('@abcdefghijklmnop')).not.toBeNull();
  });
});

describe('blueskyHandleError (shared vectors with the server)', () => {
  it('a bare name without a dot is invalid, with or without @', () => {
    expect(blueskyHandleError('name')).toContain('@name');
    expect(blueskyHandleError('@name')).toContain('@name');
  });

  it('dotted handles are valid, with or without @', () => {
    expect(blueskyHandleError('name.bsky.social')).toBeNull();
    expect(blueskyHandleError('@name.bsky.social')).toBeNull();
    expect(blueskyHandleError('my.domain.com')).toBeNull();
    expect(blueskyHandleError('@a.bsky.social @b.example.com')).toBeNull();
  });

  it('blank is valid', () => {
    expect(blueskyHandleError('')).toBeNull();
    expect(blueskyHandleError(null)).toBeNull();
  });

  it('a pasted URL or text that is not a domain-like handle is invalid', () => {
    expect(blueskyHandleError('https://x.com/foo')).not.toBeNull();
    expect(blueskyHandleError('name..bsky')).not.toBeNull();
    expect(blueskyHandleError('na me.bsky.social, bad/x.com')).not.toBeNull();
  });

  it('a bsky.app profile URL is accepted as its handle', () => {
    expect(blueskyHandleError('https://bsky.app/profile/name.bsky.social')).toBeNull();
  });
});
