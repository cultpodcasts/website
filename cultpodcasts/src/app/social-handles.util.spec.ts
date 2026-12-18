import { describe, expect, it } from 'vitest';
import { normaliseHandles, normaliseHashTags, twitterHandleError } from './social-handles.util';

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

  it('turns a bsky.app profile URL into the handle', () => {
    expect(normaliseHandles('https://bsky.app/profile/star.bsky.social', 'bluesky')).toBe('@star.bsky.social');
  });

  it('keeps a Bluesky custom-domain handle and adds only the @', () => {
    expect(normaliseHandles('name.example.com', 'bluesky')).toBe('@name.example.com');
  });

  it('gives a bare Bluesky name only an @ (never guesses .bsky.social)', () => {
    expect(normaliseHandles('sheffieldstar', 'bluesky')).toBe('@sheffieldstar');
  });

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
