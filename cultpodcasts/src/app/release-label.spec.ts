import { knownRelease, releaseDateLabel, releaseYearLabel } from './release-label';

describe('knownRelease', () => {
  it('keeps a real release and drops a missing, unparseable or 0001-01-01 one', () => {
    expect(knownRelease('2026-07-17T09:30:00Z')).toBe('2026-07-17T09:30:00Z');
    expect(knownRelease(undefined)).toBeNull();
    expect(knownRelease('not-a-date')).toBeNull();
    expect(knownRelease('0001-01-01T00:00:00Z')).toBeNull();
  });
});

describe('releaseDateLabel', () => {
  it('formats a Date as day, short month, year', () => {
    expect(releaseDateLabel(new Date('2026-07-17T09:30:00Z'))).toBe('17 Jul 2026');
  });

  it('formats an ISO string the same as the equivalent Date', () => {
    const iso = '2019-11-03T12:00:00Z';
    expect(releaseDateLabel(iso)).toBe(releaseDateLabel(new Date(iso)));
  });

  it('keeps day-before-month ordering regardless of the runtime locale', () => {
    // en-US default would render "Jul 7, 2026" and read as 7 November when re-parsed.
    expect(releaseDateLabel(new Date(2026, 6, 7))).toBe('7 Jul 2026');
  });

  it('returns undefined for a missing or unparseable release', () => {
    expect(releaseDateLabel(undefined)).toBeUndefined();
    expect(releaseDateLabel('not-a-date')).toBeUndefined();
  });

  it('returns undefined for the search default release of a playable with none (0001-01-01)', () => {
    expect(releaseDateLabel('0001-01-01T00:00:00Z')).toBeUndefined();
  });
});

describe('year-only releases (RPP #2024)', () => {
  it('shows only the year when releaseYearOnly is set', () => {
    expect(releaseDateLabel('1979-01-01T00:00:00Z', true)).toBe('1979');
    expect(releaseDateLabel(new Date('1979-01-01T00:00:00Z'), true)).toBe('1979');
    expect(releaseYearLabel(new Date('1979-01-01T00:00:00Z'), true)).toBe('1979');
  });

  it('shows only the year for the API year text', () => {
    expect(releaseDateLabel('1979')).toBe('1979');
    expect(releaseYearLabel('1979')).toBe('1979');
  });

  it('leaves a dated release alone, and has no year for no release', () => {
    expect(releaseDateLabel('1979-01-01T00:00:00Z')).toBe('1 Jan 1979');
    expect(releaseYearLabel('1979-01-01T00:00:00Z', false)).toBeNull();
    expect(releaseYearLabel(undefined, true)).toBeNull();
    expect(releaseYearLabel('0001-01-01T00:00:00Z', true)).toBeNull();
  });
});
