/**
 * Elimination terms (website #811, RPP #1975). Mirrors the server's add rules (RPP docs/elimination-terms.md) so the
 * page can say why Add is blocked before a round trip: terms are stored trimmed and lower-cased, 3 to 100 characters,
 * not `.` or `..`, no `/`, `\` or control characters (a term is a route segment on DELETE), at most 500 in the list.
 * The server stays the authority: a 400 is still handled.
 */
export const ELIMINATION_TERM_MIN_LENGTH = 3;
export const ELIMINATION_TERM_MAX_LENGTH = 100;
export const ELIMINATION_TERMS_LIMIT = 500;

/** Trimmed and lower-cased, exactly as the server stores it. */
export function normaliseEliminationTerm(raw: string): string {
  return (raw ?? '').trim().toLowerCase();
}

/**
 * Why Add is blocked for this input, or null when it may be sent. A re-add of an existing term is reported as a
 * duplicate even at the list limit.
 */
export function eliminationTermAddBlocked(raw: string, existing: readonly string[]): string | null {
  const term = normaliseEliminationTerm(raw);
  if (!term) {
    return 'Enter a term to add.';
  }
  if (term.length < ELIMINATION_TERM_MIN_LENGTH) {
    return `A term needs at least ${ELIMINATION_TERM_MIN_LENGTH} characters: a shorter one would match most episodes.`;
  }
  if (term.length > ELIMINATION_TERM_MAX_LENGTH) {
    return `A term can be at most ${ELIMINATION_TERM_MAX_LENGTH} characters.`;
  }
  if (term === '.' || term === '..') {
    return 'A term cannot be “.” or “..”.';
  }
  if (term.includes('/')) {
    return 'A term cannot contain “/”.';
  }
  if (term.includes('\\')) {
    return 'A term cannot contain “\\”.';
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(term)) {
    return 'A term cannot contain control characters.';
  }
  if (existing.some(t => t.toLowerCase() === term)) {
    return 'That term is already in the list.';
  }
  if (existing.length >= ELIMINATION_TERMS_LIMIT) {
    return `The list is full (${ELIMINATION_TERMS_LIMIT} terms): remove one before adding another.`;
  }
  return null;
}

/** Message for a failed call; empty status (0) is a network failure. */
export function eliminationTermErrorMessage(status: number, action: 'load' | 'add' | 'remove'): string {
  if (status === 409) {
    return 'The list was changed by someone else while you were saving. Nothing was saved: the list has been reloaded, try again.';
  }
  if (status === 400) {
    return 'The server rejected that term. Nothing was saved.';
  }
  if (status === 401 || status === 403) {
    return 'Elimination terms need the admin permission.';
  }
  const verb = action === 'load' ? 'could not be loaded' : action === 'add' ? 'could not be added' : 'could not be removed';
  return `The term list ${action === 'load' ? verb : `change failed: the term ${verb}`}.`;
}

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** What the confirm says a retroactive add will remove. */
export function eliminationTermMatchesText(matches: { episodes: number; tvShowEpisodes: number; newsReports: number }): string {
  return `It will also mark ${counted(matches.episodes, 'podcast episode')}, ${counted(matches.tvShowEpisodes, 'TV episode')} `
    + `and ${counted(matches.newsReports, 'news report')} already stored as removed, whatever their age. `
    + 'Removing the term later does not restore them.';
}
