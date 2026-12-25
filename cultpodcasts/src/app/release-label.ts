/**
 * The release, or null when there is none: missing, unparseable, or the 0001-01-01 search default of a playable with no
 * release (e.g. a film created for a trailer before it is out, RPP #1418). Feed it to the date pipe, which renders null
 * as nothing.
 */
export function knownRelease(release: Date | string | null | undefined): Date | string | null {
  if (!release) {
    return null;
  }
  const date = release instanceof Date ? release : new Date(release);
  return Number.isNaN(date.getTime()) || date.getUTCFullYear() <= 1 ? null : release;
}

/**
 * The year alone when that is all that is known of a release (RPP #2024): a search document marked `releaseYearOnly`
 * (its `release` is 1 January), or the API's `yyyy` text. Null otherwise, and when there is no release.
 */
export function releaseYearLabel(release: Date | string | null | undefined, releaseYearOnly?: boolean): string | null {
  const known = knownRelease(release);
  if (known === null || !(releaseYearOnly || (typeof known === 'string' && /^\d{4}$/.test(known)))) {
    return null;
  }
  return String(new Date(known).getUTCFullYear());
}

/**
 * Human-readable publication date for an episode (e.g. `17 Jul 2026`).
 *
 * The locale is pinned rather than left to the runtime default: server-side
 * rendering commonly resolves to `en-US` while a UK browser resolves to
 * `en-GB`, and the differing token order would produce a hydration mismatch.
 */
export function releaseDateLabel(release: Date | string | undefined, releaseYearOnly?: boolean): string | undefined {
  if (!release) {
    return undefined;
  }
  const year = releaseYearLabel(release, releaseYearOnly);
  if (year !== null) {
    return year;
  }
  const date = release instanceof Date ? release : new Date(release);
  // A playable with no release (e.g. a film created for a trailer before it is out, RPP #1418) has the default
  // 0001-01-01 in search: show no date rather than "1 Jan 1".
  if (knownRelease(date) === null) {
    return undefined;
  }
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}
