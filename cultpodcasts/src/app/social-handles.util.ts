/**
 * Social handle / hash tag normalisation shared by the podcast, person, news organisation and TV show
 * dialogs (website#791). Mirrors the server rule (RPP companion), so a value is idempotent:
 * normalising it twice gives the same text.
 *
 * Handles: split on whitespace and commas, strip x.com / twitter.com / bsky.app profile URLs to the name,
 * exactly one leading `@`, a lone `@` dropped, case-insensitive duplicates dropped (first spelling kept),
 * rejoined with single spaces. A Bluesky domain handle keeps its domain; a bare name gets `@` only
 * (never a guessed `.bsky.social`).
 */

/** Which profile URLs to turn into a name: Twitter (x.com / twitter.com), Bluesky (bsky.app) or both. */
export type SocialNetwork = 'twitter' | 'bluesky' | 'any';

/** A Twitter / X name: 1 to 15 letters, digits or underscores. */
const twitterNamePattern = /^[A-Za-z0-9_]{1,15}$/;

const twitterUrl = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/@?([A-Za-z0-9_]+)(?:[/?#].*)?$/i;
const blueskyUrl = /^(?:https?:\/\/)?(?:www\.)?bsky\.app\/profile\/@?([^/?#\s]+)(?:[/?#].*)?$/i;

function tokens(value: string | null | undefined): string[] {
  return (value ?? '').split(/[\s,]+/).filter(Boolean);
}

function unique(parts: string[]): string[] {
  const seen = new Set<string>();
  return parts.filter(part => {
    const key = part.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function profileName(token: string, network: SocialNetwork): string {
  if (network !== 'bluesky') {
    const match = twitterUrl.exec(token);
    if (match) {
      return match[1];
    }
  }
  if (network !== 'twitter') {
    const match = blueskyUrl.exec(token);
    if (match) {
      return match[1].replace(/\.+$/, '');
    }
  }
  return token;
}

/** Space-delimited handles, each with exactly one leading `@`. Empty stays empty. */
export function normaliseHandles(value: string | null | undefined, network: SocialNetwork = 'any'): string {
  const handles = tokens(value)
    .map(token => profileName(token, network).replace(/^@+/, ''))
    .filter(name => name.length > 0)
    .map(name => `@${name}`);
  return unique(handles).join(' ');
}

/** Space-delimited hash tags, each with exactly one leading `#`. Empty stays empty. */
export function normaliseHashTags(value: string | null | undefined): string {
  const tags = tokens(value)
    .map(token => token.replace(/^#+/, ''))
    .filter(name => name.length > 0)
    .map(name => `#${name}`);
  return unique(tags).join(' ');
}

/**
 * Curator message for a Twitter handle field that cannot be saved, or null when it can. Blank is allowed.
 * Checked after {@link normaliseHandles}, so a missing `@` is never an error.
 */
export function twitterHandleError(value: string | null | undefined): string | null {
  const invalid = tokens(normaliseHandles(value, 'twitter')).find(handle => !twitterNamePattern.test(handle.slice(1)));
  return invalid === undefined
    ? null
    : `${invalid} is not a valid Twitter handle (1 to 15 letters, digits or underscores).`;
}
