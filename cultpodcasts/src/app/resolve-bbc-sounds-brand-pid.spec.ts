import { describe, expect, it } from 'vitest';
import {
  parseBareBbcSoundsBrandPid,
  resolveBbcSoundsBrandPid
} from './resolve-bbc-sounds-brand-pid';

describe('resolveBbcSoundsBrandPid (#734)', () => {
  it('parseBareBbcSoundsBrandPid accepts only a trimmed programme PID', () => {
    expect(parseBareBbcSoundsBrandPid('  M000psj8  ')).toBe('m000psj8');
    expect(parseBareBbcSoundsBrandPid('https://www.bbc.co.uk/sounds/brand/m000psj8')).toBeNull();
    expect(parseBareBbcSoundsBrandPid('')).toBeNull();
  });

  it('returns a bare programme PID lowercased', () => {
    expect(resolveBbcSoundsBrandPid('  M000psj8  ')).toBe('m000psj8');
  });

  it('extracts the PID from a Sounds brand URL', () => {
    expect(resolveBbcSoundsBrandPid('https://www.bbc.co.uk/sounds/brand/m000psj8')).toBe('m000psj8');
  });

  it('extracts the PID from a programmes URL with a trailing slash', () => {
    expect(resolveBbcSoundsBrandPid('https://www.bbc.co.uk/programmes/m000psj8/')).toBe('m000psj8');
  });

  it('extracts the PID from the podcasts.files.bbci.co.uk RSS URL', () => {
    expect(resolveBbcSoundsBrandPid('https://podcasts.files.bbci.co.uk/m000psj8.rss')).toBe('m000psj8');
  });

  it('extracts the PID from a Sounds play URL (episode PID may differ from brand)', () => {
    expect(resolveBbcSoundsBrandPid('https://www.bbc.co.uk/sounds/play/m001abcd')).toBe('m001abcd');
  });

  it('accepts host without scheme', () => {
    expect(resolveBbcSoundsBrandPid('www.bbc.co.uk/sounds/brand/m000psj8')).toBe('m000psj8');
  });

  it('returns null for empty or non-BBC input', () => {
    expect(resolveBbcSoundsBrandPid('')).toBeNull();
    expect(resolveBbcSoundsBrandPid('   ')).toBeNull();
    expect(resolveBbcSoundsBrandPid('https://open.spotify.com/show/abc')).toBeNull();
    expect(resolveBbcSoundsBrandPid('not a pid')).toBeNull();
  });
});
